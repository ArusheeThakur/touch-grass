"""Physical layout of the pictured keyboard in key units: (label, KeyboardEvent.code(s), x, width, row)."""
FY = -0.4  # function row top (number row is row 1 → y in [1, 2])

def build():
    K = []
    def row(r, items, x=0.0):
        for it in items:
            if it is None:
                continue
            lab, code, w = it[0], it[1], it[2]
            gap = it[3] if len(it) > 3 else 0
            x += gap
            K.append(dict(label=lab, codes=code if isinstance(code, list) else [code], x=x, w=w, row=r))
            x += w
    # function row: measured centres (key units) – the photo's F-row spacing is not exactly 1u
    fcent = [("Esc", "Escape", 0.47)] + \
        [(f"F{i}", f"F{i}", 2.31 + (i - 1) * 1.013) for i in range(1, 5)] + \
        [(f"F{i}", f"F{i}", 6.26 + (i - 5) * 0.947) for i in range(5, 9)] + \
        [(f"F{i}", f"F{i}", 10.32 + (i - 9) * 0.987) for i in range(9, 13)] + \
        [("PrtSc", ["PrintScreen", "F13"], 14.45), ("Pause", ["Pause", "F14"], 15.52)]
    for lab, code, c in fcent:
        K.append(dict(label=lab, codes=code if isinstance(code, list) else [code], x=c - 0.475, w=0.95, row=FY))
    row(1, [("~", "Backquote", 1)] + [(c, f"Digit{c}", 1) for c in "1234567890"] +
        [("-", "Minus", 1), ("=", "Equal", 1), ("Backspace", "Backspace", 2), ("Home", ["Home", "Insert"], 1, 0.25)])
    row(2, [("Tab", "Tab", 1.5)] + [(c, f"Key{c}", 1) for c in "QWERTYUIOP"] +
        [("[", "BracketLeft", 1), ("]", "BracketRight", 1), ("\\", "Backslash", 1.5), ("PgUp", ["PageUp", "Delete"], 1, 0.25)])
    row(3, [("Caps", "CapsLock", 1.75)] + [(c, f"Key{c}", 1) for c in "ASDFGHJKL"] +
        [(";", "Semicolon", 1), ("'", "Quote", 1), ("Enter", ["Enter", "NumpadEnter"], 2.25), ("PgDn", ["PageDown", "End"], 1, 0.25)])
    row(4, [("ShiftL", "ShiftLeft", 2.25)] + [(c, f"Key{c}", 1) for c in "ZXCVBNM"] +
        [(",", "Comma", 1), (".", "Period", 1), ("/", "Slash", 1), ("ShiftR", "ShiftRight", 1.75), ("Up", "ArrowUp", 1, 0.25)])
    row(5, [("CtrlL", "ControlLeft", 1.25), ("Win", ["MetaLeft", "OSLeft"], 1.25), ("AltL", "AltLeft", 1.25),
            ("Space", "Space", 6.25), ("Cmd", ["MetaRight", "AltRight", "OSRight"], 1), ("Fn", ["ContextMenu", "Fn"], 1),
            ("CtrlR", "ControlRight", 1), ("Left", "ArrowLeft", 1, 0.25), ("Down", "ArrowDown", 1), ("Right", "ArrowRight", 1)])
    return K
