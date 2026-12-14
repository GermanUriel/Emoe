export const IS_LOCAL_DEVELOPMENT = typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

export const API_BASE_URL = IS_LOCAL_DEVELOPMENT
  ? 'http://127.0.0.1:3001/api'
  : '/api';
