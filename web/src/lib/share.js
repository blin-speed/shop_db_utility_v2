export function buildPatronLink(token, baseUrl = '') {
  if (!token) return '';
  const origin = baseUrl ? baseUrl.replace(/\/+$/, '') : window.location.origin;
  return `${origin}/p/${token}`;
}

export async function sharePatronLink({ token, clientName, orderId, baseUrl = '' }) {
  const url = buildPatronLink(token, baseUrl);
  if (!url) return 'missing';
  const title = orderId ? `Order ${orderId}` : 'Your order updates';
  const text = clientName
    ? `${clientName}, track your order here:`
    : 'Track your order here:';

  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch {
      // Fallback to clipboard if user dismissed or share unsupported
    }
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(url);
    return 'copied';
  }
  return 'copied';
}

export function buildWhatsAppUrl({ phone, token, clientName, orderId, baseUrl = '' }) {
  const url = buildPatronLink(token, baseUrl);
  const digits = (phone || '').replace(/[^\d]/g, '');
  const greeting = clientName ? `Namaste ${clientName}, ` : 'Namaste, ';
  const ref = orderId ? `order ${orderId}` : 'your order';
  const message = `${greeting}you can check the latest status of ${ref} here: ${url}`;
  const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}
