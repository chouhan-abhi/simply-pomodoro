# Pastel Pomodoro (Chrome Extension)

Minimal pastel Pomodoro timer Chrome extension (Manifest V3) with:
- **70 / 30 vertical split**: Light pastel green timer + dark pastel green controls & ephemeral task list
- **Popout timer**: Compact floating digital clock with Reset, `+5m`, and Back controls
- **Focus & Break cues**: Axe-in-log idle icon and shaking coffee cup break prompt
- **Ambient focus sounds**: Soft White Noise, Gentle Ticking, Soft Typing, and Rain Breeze
- **Water reminder**: Configurable hydration notifications (default 30 min)

## Install on Another Device

```bash
npm install -g pastel-pomodoro-chrome
pastel-pomodoro
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the folder path printed by `pastel-pomodoro`.
