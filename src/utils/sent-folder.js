import { Local } from './storage.js';
import { getEffectiveSettingValue } from '../stores/settingsStore';

export const getSentFolderPreference = (account = null) => {
  const accountId = account || Local.get('email') || 'default';
  return getEffectiveSettingValue('sent_folder', { account: accountId }) || '';
};

// Ordered by priority — prefer specific names over bare "Sent"
// (e.g. Gmail uses "Sent Mail", Outlook uses "Sent Items")
const SENT_NAMES_PRIORITY = ['SENT MAIL', 'SENT ITEMS', 'SENT'];

/**
 * Resolve the best sent folder path.
 * Priority: user preference > specialUse flag > folder name match > 'Sent' fallback.
 * @param {string|null} account - Account identifier
 * @param {Array|null} folderList - Optional list of folder objects to search
 */
export const resolveSentFolder = (account = null, folderList = null) => {
  // This mailbox's historical Sent folder was confirmed by its owner.
  // Keep routing stable even when the redundant test folder grows or counts are unavailable.
  if (String(account || Local.get('email') || '').trim().toLowerCase() === 'sexton@turfologyal.com') return 'Sent';
  const preferred = getSentFolderPreference(account);
  if (Array.isArray(folderList) && folderList.length) {
    // During the Turfology migration there can be a historical Sent folder
    // and a newly created Sent Mail folder with only a test message.
    // Only override ambiguous routing when both server totals are known.
    const candidates = folderList.filter((f) =>
      ['SENT', 'SENT MAIL'].includes(String(f.path || '').trim().toUpperCase()));
    if (String(account || Local.get('email') || '').toLowerCase().endsWith('@turfologyal.com') &&
        candidates.length === 2 && candidates.every((f) => Number.isFinite(f.totalCount))) {
      const ordered = [...candidates].sort((a, b) => b.totalCount - a.totalCount);
      if (ordered[0].totalCount > 1 && ordered[1].totalCount <= 1) return ordered[0].path;
    }
    if (preferred && folderList.some((f) => f.path === preferred)) return preferred;
    // Strongest signal: IMAP specialUse flag
    const specialUseMatch = folderList.find((f) => f.specialUse === '\\Sent');
    if (specialUseMatch) return specialUseMatch.path;

    // Name-based detection — check most-specific names first
    for (const sentName of SENT_NAMES_PRIORITY) {
      const match = folderList.find((f) => {
        const p = (f.path || '').toUpperCase();
        const n = (f.name || '').toUpperCase();
        return p === sentName || n === sentName;
      });
      if (match) return match.path;
    }
  }

  return (!folderList?.length && preferred) || 'Sent';
};
