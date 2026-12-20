// Keyboard + mouse controls. Keys steer the yoke, the mouse can too
// (hold the left button and move), wheel works the throttle lever.
export function createInput(canvas, hooks) {
  const keys = new Set();
  const state = {
    pitch: 0, roll: 0, throttleDelta: 0, brake: false, boost: false,
    mouseDown: false, mouseX: 0.5, mouseY: 0.5, usingMouse: false,
  };
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (e.repeat) return;
    keys.add(k);
    hooks.onKey?.(k);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointerdown', (e) => {
    state.mouseDown = true; state.usingMouse = true;
    state.mouseX = e.clientX / window.innerWidth;
    state.mouseY = e.clientY / window.innerHeight;
    hooks.onPointer?.();
  });
  window.addEventListener('pointerup', () => { state.mouseDown = false; });
  window.addEventListener('pointermove', (e) => {
    if (!state.mouseDown) return;
    state.mouseX = e.clientX / window.innerWidth;
    state.mouseY = e.clientY / window.innerHeight;
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    hooks.onWheel?.(e.deltaY < 0 ? 0.06 : -0.06);
  }, { passive: false });

  // Fold the raw devices into one control sample for the flight model.
  function sample() {
    let pitch = 0, roll = 0, thr = 0;
    if (keys.has('w') || keys.has('arrowup')) pitch += 1;
    if (keys.has('s') || keys.has('arrowdown')) pitch -= 1;
    if (keys.has('a') || keys.has('arrowleft')) roll -= 1;
    if (keys.has('d') || keys.has('arrowright')) roll += 1;
    if (keys.has('r') || keys.has('shift')) thr += 0.55;
    if (keys.has('f') || keys.has('control')) thr -= 0.55;
    if (state.mouseDown) {
      // Mouse yoke: right of centre banks right, above centre climbs.
      roll += (state.mouseX - 0.5) * 2.4;
      pitch += (0.5 - state.mouseY) * 2.2;
    }
    state.pitch = Math.max(-1, Math.min(1, pitch));
    state.roll = Math.max(-1, Math.min(1, roll));
    state.throttleDelta = thr;
    state.brake = keys.has(' ') || keys.has('b');
    state.boost = keys.has('e');
    return state;
  }
  return { keys, state, sample };
}
