# @advjs/plugin-google-lyria

Official Google Lyria music generation adapter for ADV.JS authoring hosts using the Gemini Interactions API (`v1beta/interactions`).

## Requirements

- Node.js `>=24.15.0` (uses native `fetch`, no extra third-party runtime dependencies).
- A Google AI Studio / Gemini API key supplied to a trusted Node host via `GEMINI_API_KEY` or `options.apiKey`.
- Paid tier API access is required for full-song generation models (`lyria-4`, `lyria-3.5`).

## Models

| Model                  | Formats      | Length   | Notes                                                                                      |
| ---------------------- | ------------ | -------- | ------------------------------------------------------------------------------------------ |
| `lyria-4`              | `mp3`, `wav` | ~45–300s | 48 kHz stereo, lyrics + instrumental, C2PA + SynthID (~USD 0.10/request)                   |
| `lyria-3.5`            | `mp3`, `wav` | ~30–180s | Full songs, lyrics + instrumental (~USD 0.10/request)                                      |
| `lyria-3-clip-preview` | `mp3`, `wav` | ~30s     | Short clips/loops; cost estimate is `null` and requires explicit `allowUnknownCost` review |

## Usage

```ts
import { createGoogleLyriaMusicProvider } from '@advjs/plugin-google-lyria'

export default defineAdvConfig({
  authoring: {
    music: {
      defaultProvider: 'google-lyria',
      defaultModel: 'lyria-4',
      providers: [createGoogleLyriaMusicProvider()],
    },
  },
})
```

Generated audio files are written to `<projectRoot>/.advjs/music/previews/google-lyria/` and must be explicitly audited and approved before binding into story Flow/Markdown. This plugin never logs API keys or prompt prose and never retries uncertain charged requests automatically.
