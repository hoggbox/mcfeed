# MC Feed – Milledgeville Connect Community Feed

Real-time local community feed for alerts, traffic, hazards, and general posts. Built with Node.js / Express / MongoDB / Socket.io + vanilla JS frontend.

## Features

- User registration & login (JWT, 30-day tokens)
- Posts with text, category (roadblock/traffic/accident/hazard/general), optional location
- Media uploads: up to 4 images or 1 video (stored in GridFS)
- Reactions (like, love, haha, wow, sad, angry)
- Threaded comments (one level of replies)
- Real-time updates via Socket.io
- Admin role (first user matching `ADMIN_EMAIL` becomes admin)
- Rate limiting, input sanitization, file type sniffing

## Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment**
   Copy `.env` and update if needed:
   - `MONGODB_URI` – your MongoDB Atlas (or local) connection string
   - `JWT_SECRET` – long random string
   - `ADMIN_EMAIL` – email that receives admin role on register
   - `PUBLIC_URL` – public base URL (for media links)
   - `CORS_ORIGIN` – comma-separated allowed origins, or leave blank for open

3. **Run**
   ```bash
   npm start
   ```
   Server listens on `PORT` (default 3000).

4. **Open**
   Visit `http://localhost:3000`

## Project Structure

```
mcfeed/
├── public/          # Frontend (index.html, styles.css, app.js)
├── models/          # User, Post, Comment
├── routes/          # auth, posts, comments, media
├── middleware/      # auth
├── utils/           # helpers (http, media/GridFS, reactions, shape)
├── server.js
├── package.json
└── .env
```

## API Overview

- `POST /api/auth/register` · `POST /api/auth/login` · `GET /api/auth/me`
- `GET/POST /api/posts` · `GET/PUT/DELETE /api/posts/:id` · `POST /api/posts/:id/react`
- `GET/POST /api/posts/:id/comments` · comment CRUD + react
- `GET /media/:id` (supports Range for video)

Socket events: `post:new`, `post:update`, `post:delete`, `post:reactions`, `comment:*`

## Notes

- Media is stored in MongoDB GridFS (`media` bucket).
- Comments on archived posts are closed (archive logic reserved for later).
- Admin posts are marked `permanent`.
- Frontend is a single-page app with no build step – just open the browser.

## Push Notifications (Capacitor + Firebase)

1. Create a Firebase project and download the service account JSON.
2. Either:
   - Set `FIREBASE_SERVICE_ACCOUNT` in `.env` to the full JSON string (one line), or
   - Place the JSON file on the server and set `GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccount.json`
3. In your Capacitor app:
   - `npm install @capacitor/push-notifications`
   - `npx cap sync`
   - Add `google-services.json` (Android) and the iOS GoogleService-Info.plist
   - Enable the Push Notifications plugin in `capacitor.config.ts` / Info.plist as needed
4. When a user logs in, the app automatically requests permission and registers the device token.
5. Every new post triggers a push to all registered devices.

The notification title is `New {category} alert` and the body is the start of the post content. Tapping it can scroll to the post.
