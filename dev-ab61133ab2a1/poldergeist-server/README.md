# POLDERGEIST server

One small Node process for the game:

- **`/mqtt`**: an MQTT-over-WebSocket relay. The game uses it for player presence, chat, parties and
  shared monsters. Only `poldergeist/v1/…` topics are allowed, with size and rate limits.
- **`/save/<code>`**: cloud saves (GET / PUT / DELETE; the game's Settings has a "Delete my hero from the server" button). Each character has a secret code; it is shown in the
  game under Settings ⚙ and can be pasted on the start screen of another device.
- **`/health`**: `{ ok, online }`.

## Run locally

```
npm install
npm start              # http://localhost:8080, ws://localhost:8080/mqtt
```

Open the game with `?srv=http://localhost:8080` to use it.

## Deploy on fly.io

```
cd poldergeist-server
fly launch --copy-config --no-deploy      # pick a free app name if "poldergeist" is taken
fly volumes create pg_data --size 1 --region ams
fly deploy
```

Then point the game at it: in `poldergeist/index.html` set

```html
<script>window.PG_SERVER = 'https://<your-app>.fly.dev';</script>
```

Without `PG_SERVER` the game falls back to the public EMQX broker (no cloud saves).

The save API only answers pages from `ALLOWED_ORIGINS` / `ALLOWED_SUFFIXES` (and localhost), keeps at most
`MAX_SAVES` saves, and allows each IP `NEW_SAVES_PER_IP_DAY` new saves and `WRITES_PER_IP_MIN` writes per minute.
Live at https://poldergeist.fly.dev.
The app keeps one small machine running (`min_machines_running = 1`) so the world stays online.
