// Clean Android Nearby Connections Multiplayer Bridge
// Exposes window.NAPMultiplayerBridge for 1v1 Race & Cops-vs-Racers inside Android WebView.
// If the Android host injects window.AndroidNearby (via addJavascriptInterface), calls forward seamlessly.

export function installNAPMultiplayerBridge(gameHooks) {
  const listeners = new Map();
  let connected = false;
  let role = 'solo'; // 'solo' | 'host' | 'client' | 'racer' | 'cop'
  let mode = '1v1_race'; // '1v1_race' | 'cops_vs_racers'
  let localPeerId = 'local_' + Math.random().toString(36).slice(2, 8);
  let roomCode = null;
  let remotePeers = new Map();
  let lastBroadcastTime = 0;

  function emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const cb of set) {
      try {
        cb(payload);
      } catch (err) {
        console.warn('[NAPMultiplayerBridge] listener error:', err);
      }
    }
  }

  function nativeCall(method, ...args) {
    if (typeof window.AndroidNearby !== 'undefined' && typeof window.AndroidNearby[method] === 'function') {
      try {
        return window.AndroidNearby[method](...args);
      } catch (err) {
        console.warn('[NAPMultiplayerBridge] native call failed:', method, err);
      }
    }
    return null;
  }

  const bridge = {
    version: '1.0.0',
    protocol: 'NAP_NEARBY_CONNECTIONS_V1',

    getStatus() {
      return {
        connected,
        role,
        mode,
        localPeerId,
        roomCode,
        peerCount: remotePeers.size,
        nativeAvailable: typeof window.AndroidNearby !== 'undefined',
      };
    },

    setMode(nextMode) {
      if (nextMode === '1v1_race' || nextMode === 'cops_vs_racers') {
        mode = nextMode;
        emit('modeChanged', { mode });
        nativeCall('setMode', mode);
      }
      return mode;
    },

    startHost(options = {}) {
      role = options.role || 'host';
      mode = options.mode || mode;
      roomCode = options.roomCode || Math.random().toString(36).slice(2, 6).toUpperCase();
      nativeCall('startAdvertising', JSON.stringify({ localPeerId, mode, roomCode }));
      emit('hosting', { localPeerId, mode, roomCode });
      return { localPeerId, mode, roomCode };
    },

    startDiscovery(options = {}) {
      role = options.role || 'client';
      mode = options.mode || mode;
      nativeCall('startDiscovery', JSON.stringify({ localPeerId, mode }));
      emit('discovering', { localPeerId, mode });
      return { localPeerId, mode };
    },

    connectPeer(endpointId, metadata = {}) {
      connected = true;
      remotePeers.set(endpointId, {
        endpointId,
        role: metadata.role || (mode === 'cops_vs_racers' ? 'cop' : 'racer'),
        paint: metadata.paint || 'rosso',
        lastState: null,
        updatedAt: performance.now(),
      });
      nativeCall('requestConnection', endpointId, JSON.stringify(metadata));
      emit('peerConnected', { endpointId, metadata });
      if (gameHooks && gameHooks.onPeerConnected) {
        gameHooks.onPeerConnected(endpointId, remotePeers.get(endpointId));
      }
    },

    disconnect() {
      connected = false;
      role = 'solo';
      roomCode = null;
      remotePeers.clear();
      nativeCall('disconnectAll');
      emit('disconnected', {});
      if (gameHooks && gameHooks.onDisconnected) {
        gameHooks.onDisconnected();
      }
    },

    // Called every tick by the game loop; throttled to 30Hz for low-latency Nearby payloads
    sendLocalState(state) {
      if (!connected) return;
      const now = performance.now();
      if (now - lastBroadcastTime < 33) return;
      lastBroadcastTime = now;

      const packet = {
        t: Math.round(now),
        id: localPeerId,
        m: mode,
        r: role,
        p: [
          +state.x.toFixed(2),
          +state.y.toFixed(2),
          +state.z.toFixed(2),
        ],
        q: [
          +state.qx.toFixed(3),
          +state.qy.toFixed(3),
          +state.qz.toFixed(3),
          +state.qw.toFixed(3),
        ],
        v: +state.speedKmh.toFixed(1),
        st: +state.steer.toFixed(2),
        br: state.braking ? 1 : 0,
        ni: state.nitro ? 1 : 0,
        sr: state.sirens ? 1 : 0,
        s: +state.trackS.toFixed(4),
      };
      nativeCall('sendPayload', JSON.stringify(packet));
      emit('localStateSent', packet);
    },

    // Invoked by Android WebView evaluateJavascript("window.NAPMultiplayerBridge.receiveNativePayload(...)")
    receiveNativePayload(endpointId, rawPayload) {
      try {
        const packet = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
        if (!remotePeers.has(endpointId)) {
          this.connectPeer(endpointId, { role: packet.r || 'racer' });
        }
        const peer = remotePeers.get(endpointId);
        peer.lastState = packet;
        peer.updatedAt = performance.now();
        emit('remoteState', { endpointId, packet });
        if (gameHooks && gameHooks.onRemoteState) {
          gameHooks.onRemoteState(endpointId, packet);
        }
      } catch (err) {
        console.warn('[NAPMultiplayerBridge] malformed payload:', err);
      }
    },

    receiveNativeEvent(eventType, rawDetail) {
      const detail = typeof rawDetail === 'string' ? JSON.parse(rawDetail || '{}') : rawDetail;
      if (eventType === 'endpointDisconnected' && detail.endpointId) {
        remotePeers.delete(detail.endpointId);
        if (remotePeers.size === 0) connected = false;
        if (gameHooks && gameHooks.onPeerDisconnected) {
          gameHooks.onPeerDisconnected(detail.endpointId);
        }
      }
      emit(eventType, detail);
    },

    on(event, callback) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(callback);
      return () => listeners.get(event)?.delete(callback);
    },

    getRemotePeers() {
      return Array.from(remotePeers.values());
    },
  };

  window.NAPMultiplayerBridge = bridge;
  return bridge;
}
