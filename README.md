# Secret Santa Claude

A mobile-first Secret Santa web app, built from the screen designs in [`project/`](project/).

An organiser sets up a group, gives everyone a PIN and shares one link. Each person joins with their PIN, picks their own private PIN, answers a short questionnaire, then waits for the draw. When everyone is ready the organiser draws names, and each person presses and holds to unwrap who they're buying for, along with that person's wish list.

## Run it

Requires Node 18 or newer. There are no dependencies to install.

```bash
npm start
```

Open http://localhost:3000. Set `PORT` to change the port and `DATA_FILE` to choose where groups are saved (default `data/db.json`).

```bash
npm test
```

## How it works

**Organiser flow:** Welcome → Group details (name, date, price cap) → Add members (with “I’m playing too”) → Set PINs (type them or auto-fill) → Questionnaire (reorder, required toggles, custom questions) → Share (group link, per-person PIN messages, private organiser link) → Dashboard (progress tree, remind, draw names, resend or reset PINs).

**Participant flow:** Invite → Pick your name → Enter PIN (3 tries, then a 10-minute lock) → Set your own PIN → Questionnaire (autosaves) → Waiting tree → Hold to unwrap → Your giftee’s wish list (mark as bought). Old or mistyped links show “We can’t find this group”.

**Privacy and fairness**

- PINs are stored hashed (scrypt). The organiser sees a starting PIN only until that person sets their own.
- The organiser link carries a secret key in the URL fragment. Anyone with it can manage the group, so keep it private.
- The draw runs on the server as a single random cycle, so no one draws themselves. Each person can only fetch their own giftee.
- Names can only be drawn once everyone has finished the questionnaire, and only once.

## Layout

- `server.js`: HTTP server, JSON API and JSON-file storage (no dependencies)
- `public/`: the front end (`index.html`, `app.js`, `styles.css`, and `art.js` with illustrations from the designs)
- `test/`: API and draw tests (`node --test`)
- `project/`: the original design canvas (`canvas.json` and one `.dc.html` file per screen)
