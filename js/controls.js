/**
 * Gestionnaire unifié des entrées Clavier (AZERTY/QWERTY via scancodes physiques)
 * et Manettes USB/Bluetooth (HTML5 Gamepad API) pour piloter 1 ou 2 robots omnidirectionnels
 * et contrôler individuellement leurs 7 électro-aimants.
 */
export class InputController {
  constructor(callbacks = {}) {
    this.keys = new Set();
    this.callbacks = callbacks; // { onToggleMagnet, onSetAllMagnets, onSelectMagnet, onSwitchActiveRobot, onCycleCamera }
    this.prevGamepadButtons = new Map();
    this.connectedGamepads = [];

    // Entrées tactiles multi-touch (Smartphone : Joystick gauche = déplacement, Joystick droit = rotation)
    this.touchState = {
      forward: 0,
      strafe: 0,
      turn: 0,
      boost: 1.0,
      moveActive: false,
      turnActive: false,
    };

    this._bindEvents();
  }

  /**
   * Attache les deux joysticks virtuels multi-touch indépendants (suivi par pointerId).
   */
  bindTouchJoysticks(moveZone, moveKnob, turnZone, turnKnob) {
    const applyResponseCurve = (val, dz = 0.08) => {
      const abs = Math.abs(val);
      if (abs < dz) return 0;
      const norm = Math.min(1, (abs - dz) / (1 - dz));
      return Math.sign(val) * (0.60 * norm + 0.40 * norm * norm);
    };

    // --- Joystick Gauche : Déplacement omnidirectionnel (Forward + Strafe) ---
    if (moveZone && moveKnob) {
      let movePid = null;
      let center = { x: 0, y: 0, maxR: 40 };

      const updateMove = (clientX, clientY) => {
        let dx = clientX - center.x;
        let dy = clientY - center.y;
        const dist = Math.hypot(dx, dy);
        const maxR = center.maxR;
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        moveKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;

        const rawX = dx / maxR;
        const rawY = -dy / maxR; // Haut écran = +Forward
        const radial = Math.min(1, dist / maxR);
        this.touchState.strafe = applyResponseCurve(rawX);
        this.touchState.forward = applyResponseCurve(rawY);
        this.touchState.boost = radial > 0.92 ? 1.12 : 1.0;
      };

      const resetMove = () => {
        movePid = null;
        this.touchState.moveActive = false;
        this.touchState.forward = 0;
        this.touchState.strafe = 0;
        this.touchState.boost = 1.0;
        moveKnob.style.transform = 'translate(0px, 0px)';
        moveZone.classList.remove('active');
      };

      moveZone.addEventListener('pointerdown', (e) => {
        if (movePid !== null) return;
        e.preventDefault();
        e.stopPropagation();
        movePid = e.pointerId;
        this.touchState.moveActive = true;
        moveZone.classList.add('active');
        try { moveZone.setPointerCapture(e.pointerId); } catch (_) {}

        const ring = moveZone.querySelector('.joy-ring') || moveZone;
        const rect = ring.getBoundingClientRect();
        center = {
          x: rect.left + rect.width * 0.5,
          y: rect.top + rect.height * 0.5,
          maxR: Math.max(28, rect.width * 0.34),
        };
        updateMove(e.clientX, e.clientY);
      });

      moveZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== movePid) return;
        e.preventDefault();
        e.stopPropagation();
        updateMove(e.clientX, e.clientY);
      });

      const endMove = (e) => {
        if (e.pointerId !== movePid) return;
        e.stopPropagation();
        resetMove();
      };
      moveZone.addEventListener('pointerup', endMove);
      moveZone.addEventListener('pointercancel', endMove);
      moveZone.addEventListener('lostpointercapture', resetMove);
    }

    // --- Joystick Droit : Rotation pure (Turn gauche / droite) ---
    if (turnZone && turnKnob) {
      let turnPid = null;
      let center = { x: 0, y: 0, maxR: 40 };

      const updateTurn = (clientX, clientY) => {
        let dx = clientX - center.x;
        let dy = clientY - center.y;
        const dist = Math.hypot(dx, dy);
        const maxR = center.maxR;
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        // Visuellement amorti sur Y pour bien montrer l'axe de rotation horizontal
        turnKnob.style.transform = `translate(${dx.toFixed(1)}px, ${(dy * 0.32).toFixed(1)}px)`;

        const rawTurn = Math.max(-1, Math.min(1, dx / maxR));
        this.touchState.turn = applyResponseCurve(rawTurn, 0.07);
      };

      const resetTurn = () => {
        turnPid = null;
        this.touchState.turnActive = false;
        this.touchState.turn = 0;
        turnKnob.style.transform = 'translate(0px, 0px)';
        turnZone.classList.remove('active');
      };

      turnZone.addEventListener('pointerdown', (e) => {
        if (turnPid !== null) return;
        e.preventDefault();
        e.stopPropagation();
        turnPid = e.pointerId;
        this.touchState.turnActive = true;
        turnZone.classList.add('active');
        try { turnZone.setPointerCapture(e.pointerId); } catch (_) {}

        const ring = turnZone.querySelector('.joy-ring') || turnZone;
        const rect = ring.getBoundingClientRect();
        center = {
          x: rect.left + rect.width * 0.5,
          y: rect.top + rect.height * 0.5,
          maxR: Math.max(28, rect.width * 0.34),
        };
        updateTurn(e.clientX, e.clientY);
      });

      turnZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== turnPid) return;
        e.preventDefault();
        e.stopPropagation();
        updateTurn(e.clientX, e.clientY);
      });

      const endTurn = (e) => {
        if (e.pointerId !== turnPid) return;
        e.stopPropagation();
        resetTurn();
      };
      turnZone.addEventListener('pointerup', endTurn);
      turnZone.addEventListener('pointercancel', endTurn);
      turnZone.addEventListener('lostpointercapture', resetTurn);
    }
  }

  _bindEvents() {
    window.addEventListener('keydown', (e) => {
      // Ne pas intercepter la frappe uniquement si l'utilisateur tape du texte/nombre dans un input de la modale
      const active = document.activeElement;
      const tag = active?.tagName;
      const isTextInput =
        tag === 'TEXTAREA' ||
        (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'file'].includes(active.type));
      if (isTextInput) {
        if (e.key === 'Escape') active.blur();
        return;
      }
      if (tag === 'SELECT' || tag === 'BUTTON') {
        active.blur();
      }

      const code = e.code;
      const wasDown = this.keys.has(code);
      this.keys.add(code);

      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'].includes(code)) {
        e.preventDefault();
      }

      if (wasDown) return;

      // Bascule rapide entre Robot 1 et Robot 2 en solo au clavier
      if (code === 'Tab') {
        this.callbacks.onSwitchFocusRobot?.();
        return;
      }

      // Vues rapides caméra (T = Top/Dessus, C = Cycle, F1..F7 = Vues SolidWorks de chaque côté)
      if (code === 'KeyT' || code === 'F1') {
        this.callbacks.onSelectCamera?.('top');
        return;
      }
      if (code === 'F2') {
        this.callbacks.onSelectCamera?.('side_purple');
        return;
      }
      if (code === 'F3') {
        this.callbacks.onSelectCamera?.('side_orange');
        return;
      }
      if (code === 'F4') {
        this.callbacks.onSelectCamera?.('side_left');
        return;
      }
      if (code === 'F5') {
        this.callbacks.onSelectCamera?.('side_right');
        return;
      }
      if (code === 'F6') {
        this.callbacks.onSelectCamera?.('iso');
        return;
      }
      if (code === 'F7') {
        this.callbacks.onSelectCamera?.('chase');
        return;
      }
      if (code === 'KeyC') {
        this.callbacks.onCycleCamera?.();
        return;
      }

      // Enregistrement rapide de la position/orientation actuelle dans l'éditeur de trajectoire (Touche P)
      if (code === 'KeyP') {
        this.callbacks.onRecordWaypoint?.();
        return;
      }

      // --- Électro-aimants Joueur 1 (Touches 1..7 rangée supérieure) ---
      if (code >= 'Digit1' && code <= 'Digit7') {
        const magIdx = parseInt(code.replace('Digit', ''), 10) - 1;
        this.callbacks.onToggleMagnet?.('kb1', magIdx);
        return;
      }
      if (code === 'Space') {
        this.callbacks.onSetAllMagnets?.('kb1', true);
        return;
      }
      if (code === 'KeyG' || code === 'Digit0') {
        this.callbacks.onSetAllMagnets?.('kb1', false);
        return;
      }
      if (code === 'KeyF') {
        this.callbacks.onToggleSelectedMagnet?.('kb1');
        return;
      }
      if (code === 'KeyV') {
        this.callbacks.onStepSelectedMagnet?.('kb1', 1);
        return;
      }

      // --- Électro-aimants Joueur 2 (Pavé numérique 1..7 + 0 / Entrée / Suppr) ---
      if (code >= 'Numpad1' && code <= 'Numpad7') {
        const magIdx = parseInt(code.replace('Numpad', ''), 10) - 1;
        this.callbacks.onToggleMagnet?.('kb2', magIdx);
        return;
      }
      if (code === 'Numpad0' || code === 'Enter') {
        this.callbacks.onSetAllMagnets?.('kb2', true);
        return;
      }
      if (code === 'NumpadDecimal' || code === 'Backspace' || code === 'RightShift') {
        this.callbacks.onSetAllMagnets?.('kb2', false);
        return;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });

    window.addEventListener('gamepadconnected', () => this._refreshGamepads());
    window.addEventListener('gamepaddisconnected', () => this._refreshGamepads());
  }

  _refreshGamepads() {
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    this.connectedGamepads = [];
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] && raw[i].connected) {
        this.connectedGamepads.push({ index: raw[i].index, id: raw[i].id });
      }
    }
    this.callbacks.onGamepadChange?.(this.connectedGamepads);
  }

  /**
   * Retourne les commandes { forward, strafe, turn, boost, liftDelta } pour une source donnée :
   * 'kb1' (ZQSD/WASD + A/E), 'kb2' (Flèches + O/P ou Numpad 8/9), 'gp0' (Manette 1), 'gp1' (Manette 2),
   * 'auto_p1' (Clavier J1 + Manette 1 fusionnés !).
   */
  sampleControl(source, robotId) {
    if (source === 'auto_p1') {
      const k = this._sampleKeyboard1();
      const g = this._sampleGamepad(0, robotId);
      const base = this._mergeInputs(k, g);
      return this._overlayTouchInput(base);
    }
    if (source === 'kb1') return this._overlayTouchInput(this._sampleKeyboard1());
    if (source === 'kb2') return this._sampleKeyboard2();
    if (source === 'gp0') return this._sampleGamepad(0, robotId);
    if (source === 'gp1') return this._sampleGamepad(1, robotId);
    return { forward: 0, strafe: 0, turn: 0, boost: 1.0, liftDelta: 0 };
  }

  _overlayTouchInput(base) {
    if (!this.touchState.moveActive && !this.touchState.turnActive) {
      return base;
    }
    return {
      forward: this.touchState.moveActive ? this.touchState.forward : base.forward,
      strafe: this.touchState.moveActive ? this.touchState.strafe : base.strafe,
      turn: this.touchState.turnActive ? this.touchState.turn : base.turn,
      boost: this.touchState.moveActive ? this.touchState.boost : (base.boost || 1.0),
    };
  }

  _sampleKeyboard1() {
    // KeyW/KeyS/KeyA/KeyD correspondent physiquement à Z/S/Q/D sur un clavier AZERTY français !
    const forward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const strafe  = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    // KeyQ = touche 'A' sur AZERTY (rotation gauche), KeyE = touche 'E' (rotation droite)
    const turn    = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);

    let boost = 1.0;
    if (this.keys.has('ShiftLeft')) boost = 1.28;
    else if (this.keys.has('ControlLeft') || this.keys.has('AltLeft')) boost = 0.42;

    return { forward, strafe, turn, boost };
  }

  _sampleKeyboard2() {
    const forward = (this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('ArrowDown') ? 1 : 0);
    const strafe  = (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0);
    const turn =
      (this.keys.has('Numpad9') || this.keys.has('PageDown') || this.keys.has('Period') ? 1 : 0) -
      (this.keys.has('KeyO') || this.keys.has('Numpad8') || this.keys.has('PageUp') || this.keys.has('Comma') ? 1 : 0);

    let boost = 1.0;
    if (this.keys.has('ShiftRight')) boost = 1.28;
    else if (this.keys.has('ControlRight')) boost = 0.42;

    return { forward, strafe, turn, boost, liftDelta: 0 };
  }

  _sampleGamepad(gpSlot, robotId) {
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
    if (pads.length !== this.connectedGamepads.length) {
      this._refreshGamepads();
    }
    const gp = pads[gpSlot];
    if (!gp) {
      return { forward: 0, strafe: 0, turn: 0, boost: 1.0, liftDelta: 0 };
    }

    const deadzone = (val, dz = 0.13) => {
      if (Math.abs(val) < dz) return 0;
      const norm = (Math.abs(val) - dz) / (1 - dz);
      // Courbe progressive douce (70% linéaire + 30% quadratique) pour faciliter l'alignement fin sous un aimant
      return Math.sign(val) * (0.65 * norm + 0.35 * norm * norm);
    };

    const strafe  = deadzone(gp.axes[0] || 0);
    const forward = -deadzone(gp.axes[1] || 0);
    const turn    = deadzone(gp.axes[2] || 0);

    const lt = gp.buttons[6]?.value || 0;
    const rt = gp.buttons[7]?.value || 0;
    let boost = 1.0;
    if (rt > 0.25) boost = 1.0 + 0.30 * rt;
    else if (lt > 0.25) boost = 1.0 - 0.58 * lt;

    // Actions boutons sur front montant
    const prev = this.prevGamepadButtons.get(gp.index) || [];
    const cur = gp.buttons.map((b) => !!b.pressed);
    const justPressed = (idx) => cur[idx] && !prev[idx];

    if (justPressed(4)) this.callbacks.onRobotStepMagnet?.(robotId, -1); // LB : aimant précédent
    if (justPressed(5)) this.callbacks.onRobotStepMagnet?.(robotId, +1); // RB : aimant suivant
    if (justPressed(0)) this.callbacks.onRobotToggleSelectedMagnet?.(robotId); // A / Croix : Toggle aimant sélectionné
    if (justPressed(2)) this.callbacks.onRobotSetAllMagnets?.(robotId, true);  // X / Carré : Tout activer
    if (justPressed(1)) this.callbacks.onRobotSetAllMagnets?.(robotId, false); // B / Rond : Tout lâcher
    if (justPressed(3)) this.callbacks.onCycleCamera?.();                      // Y / Triangle : Caméra

    this.prevGamepadButtons.set(gp.index, cur);

    return { forward, strafe, turn, boost };
  }

  _mergeInputs(a, b) {
    const useB = Math.hypot(b.forward, b.strafe, b.turn) > 0.02;
    if (useB) return b;
    return a;
  }
}
