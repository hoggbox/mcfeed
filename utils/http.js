const mongoose = require('mongoose');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

function requireId(id, label = 'id') {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `Invalid ${label}`);
  return id;
}

// Strict allowlist sanitizer for rich text (prevents XSS)
// Allows: b, strong, i, em, u, br, p, div, span, ul, ol, li, a (safe href only)
function sanitizeRich(str, max = 2000) {
  if (typeof str !== 'string') return '';
  try {
    // Remove control chars
    let s = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    if (s.length > max * 3) s = s.slice(0, max * 3);

    const allowedTags = new Set(['b', 'strong', 'i', 'em', 'u', 'br', 'p', 'div', 'span', 'ul', 'ol', 'li', 'a']);

    s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/gi, (match, tag) => {
      const t = tag.toLowerCase();
      if (!allowedTags.has(t)) return '';

      if (t === 'a') {
        if (match.startsWith('</')) return '</a>';
        const hrefMatch = match.match(/href\s*=\s*["']([^"']+)["']/i);
        if (!hrefMatch) return '<a>';
        const href = hrefMatch[1].trim();
        if (!/^(https?:\/\/|mailto:)/i.test(href)) return '';
        const safeHref = href.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
        return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">`;
      }

      // Strip attributes on everything else
      return match.startsWith('</') ? `</${t}>` : `<${t}>`;
    });

    // Normalize whitespace a bit and trim
    s = s.replace(/\s+/g, ' ').trim();
    return s.slice(0, max);
  } catch (err) {
    // Never crash the request — fall back to plain text
    console.error('[sanitizeRich] failed, falling back to plain:', err.message);
    return clean(str, max);
  }
}

// Keep original clean for plain fields (usernames, locations, etc.)
function clean(str, max) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, max);
}

module.exports = { HttpError, asyncHandler, requireId, clean, sanitizeRich };
