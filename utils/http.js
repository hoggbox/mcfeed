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
// Allows: b, strong, i, em, u, br, p, div, span, ul, ol, li, a (href only, limited protocols)
function sanitizeRich(str, max = 2000) {
  if (typeof str !== 'string') return '';
  // Remove control chars
  let s = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  // Basic length limit on raw
  if (s.length > max * 2) s = s.slice(0, max * 2);

  // Allow only specific tags; strip everything else
  const allowedTags = new Set(['b', 'strong', 'i', 'em', 'u', 'br', 'p', 'div', 'span', 'ul', 'ol', 'li', 'a']);
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, (match, tag) => {
    const t = tag.toLowerCase();
    if (!allowedTags.has(t)) return '';
    if (t === 'a') {
      // Only allow safe href
      const hrefMatch = match.match(/href\s*=\s*["']([^"']+)["']/i);
      if (!hrefMatch) return match.startsWith('</') ? '</a>' : '<a>';
      let href = hrefMatch[1].trim();
      if (!/^(https?:\/\/|mailto:)/i.test(href)) return '';
      // Force safe attributes
      return match.startsWith('</') ? '</a>' : `<a href="${href.replace(/"/g, '"')}" target="_blank" rel="noopener noreferrer">`;
    }
    // For other tags, strip all attributes
    return match.startsWith('</') ? `</${t}>` : `<${t}>`;
  });

  // Collapse multiple spaces/newlines a bit, trim
  s = s.replace(/\s+/g, ' ').trim();
  return s.slice(0, max);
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
