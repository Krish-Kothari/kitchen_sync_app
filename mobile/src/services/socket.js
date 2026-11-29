import { io } from 'socket.io-client';
import { API_BASE_URL } from './api';

const SOCKET_URL = API_BASE_URL.replace(/\/api\/?$/, '');

let socket = null;
let currentToken = null;
let desiredHubRoom = null;

export function connectHubSocket({ token, hubRoomKey }) {
  if (!token) return null;

  desiredHubRoom = hubRoomKey || desiredHubRoom;

  if (socket && currentToken === token) {
    if (!socket.connected) {
      socket.connect();
    } else if (desiredHubRoom) {
      socket.emit('hub:join', { hubRoomKey: desiredHubRoom });
    }
    return socket;
  }

  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
  }

  currentToken = token;
  socket = io(SOCKET_URL, {
    transports: ['websocket', 'polling'],
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });

  socket.on('connect', () => {
    if (desiredHubRoom) {
      socket.emit('hub:join', { hubRoomKey: desiredHubRoom });
    }
  });

  return socket;
}

export function ensureSocketForegroundSync(hubRoomKey) {
  if (hubRoomKey) {
    desiredHubRoom = hubRoomKey;
  }
  if (!socket) return false;

  if (!socket.connected) {
    socket.connect();
    return true;
  }

  if (desiredHubRoom) {
    socket.emit('hub:join', { hubRoomKey: desiredHubRoom });
  }
  return false;
}

export function joinHubRoom(hubRoomKey) {
  if (!hubRoomKey) return;
  desiredHubRoom = hubRoomKey;
  if (socket?.connected) {
    socket.emit('hub:join', { hubRoomKey });
  }
}

export function disconnectHubSocket() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
    currentToken = null;
    desiredHubRoom = null;
  }
}

export function getHubSocket() {
  return socket;
}
