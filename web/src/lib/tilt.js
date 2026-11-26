export function getTiltHandlers() {
  const applyTilt = (e) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const dy = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    el.style.setProperty('--tilt-x', `${(dy * -7).toFixed(2)}deg`);
    el.style.setProperty('--tilt-y', `${(dx * 7).toFixed(2)}deg`);
    el.classList.add('is-tilted');
  };

  const resetTilt = (e) => {
    const el = e.currentTarget;
    el.classList.remove('is-tilted');
    el.style.removeProperty('--tilt-x');
    el.style.removeProperty('--tilt-y');
  };

  return {
    onPointerDown: applyTilt,
    onPointerUp: resetTilt,
    onPointerLeave: resetTilt,
    onPointerCancel: resetTilt,
  };
}
