# Mobile + companion app

## Now (shipped)

- **Phone-first UI**: hamburger public nav, 48px tap targets, `font-size: 16px` inputs (no iOS zoom), safe-area padding
- **Portal bottom tabs**: Home · Board · Cal · Dues · More
- **PWA**: `manifest.webmanifest` + service worker → Add to Home Screen
- Install guide: `/install`

## Next (native companion)

Thin **Capacitor** (or RN WebView) shell around `https://lodge.example.com`:

1. Same auth / same URLs  
2. Push: stated meeting + dues reminders  
3. Optional App Store / Play listing later  

No separate backend — LodgeWare *is* the app.
