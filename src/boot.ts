/**
 * Entry point for index.html.
 *
 * On desktop, sensitive localStorage values are sealed with a key kept in the
 * OS credential store (utils/device-seal.ts). That key has to be loaded before
 * any module reads a credential, and several do so while they are first
 * evaluated (main.ts decides the route at import). So it is loaded here, and
 * the app is imported only after. Elsewhere loadDeviceKey resolves false at
 * once.
 */
import { loadDeviceKey, sealExistingLocalStorage } from './utils/device-seal';
import { isEncrypted, isSensitiveLocalKey } from './utils/crypto-store.js';

if (await loadDeviceKey({ create: true })) {
  // Values written before sealing existed, or while App Lock was on and since
  // turned off, are sealed now.
  sealExistingLocalStorage(isSensitiveLocalKey, isEncrypted);
}

// Apply Turfology's confirmed device defaults once, before settings stores mount.
// Keep the marker outside the webmail prefix so signing out does not reset preferences.
try {
  if (localStorage.getItem('turfology:defaults:v1') !== 'done') {
    const defaults = {
      compose_plain_default: 'false', attachment_reminder: 'true',
      default_reply_all: 'false', send_and_archive_default: 'false',
      undo_send_delay: '5000', mark_read_delay: '0', reader_advance: 'list',
      message_format: 'html', view_plain_text: 'false',
      reader_header_actions: JSON.stringify(['reply','replyAll','forward','archive','reportSpam','delete','toggleRead','move','star']),
    };
    for (const [key, value] of Object.entries(defaults)) localStorage.setItem('webmail_' + key, value);
    localStorage.setItem('fe:sidebar-bottom-collapsed', 'true');
    localStorage.setItem('turfology:defaults:v1', 'done');
  }
} catch { /* storage may be unavailable */ }

try {
  await import('./main');
} catch (err) {
  // The app chunk did not load. Leaving the page cancels the load, which
  // needs no handling. Otherwise it is almost always a deploy that replaced
  // the chunk this page was built against: index.html's recovery clears the
  // asset caches and reloads, as it did when the app was a static entry.
  // An error the app threw while it first ran is not a stale chunk: rethrown,
  // it reaches the fatal overlay with its stack instead of a reload.
  const page = window as unknown as {
    __fePageLeaving?: boolean;
    __feIsChunkLoadError?: (reason: unknown) => boolean;
    __feRecoverStaleChunks?: () => void;
  };
  if (!page.__fePageLeaving) {
    if (!page.__feIsChunkLoadError?.(err) || typeof page.__feRecoverStaleChunks !== 'function') {
      throw err;
    }
    console.error('[boot] the app failed to load:', err);
    page.__feRecoverStaleChunks();
  }
}
