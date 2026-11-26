export function detectDevice() {
  const hasTouch =
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
    (typeof window !== 'undefined' && window.matchMedia?.('(any-pointer: coarse)').matches);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const minScreen =
    typeof window !== 'undefined' && window.screen
      ? Math.min(window.screen.width, window.screen.height)
      : vw;

  // Catches phones even when Chrome "Desktop site" spoofs viewport width to ~980px
  const isPhone = vw < 720 || (hasTouch && minScreen < 600);
  const isTablet = !isPhone && hasTouch && vw < 1100;
  const device = isPhone ? 'phone' : isTablet ? 'tablet' : 'laptop';
  const input = hasTouch ? 'touch' : 'mouse';

  return { device, input, hasTouch };
}

export function initDeviceDetection() {
  const apply = () => {
    const { device, input } = detectDevice();
    document.documentElement.setAttribute('data-device', device);
    document.documentElement.setAttribute('data-input', input);
  };
  apply();
  window.addEventListener('resize', apply);
  return () => window.removeEventListener('resize', apply);
}
