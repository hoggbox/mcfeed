# Freedom Church — Full Community Website

Node.js + Express + MongoDB (Mongoose) site with:

- Public homepage (your redesigned design)
- User signup & login
- Role system: **user** → **poster** → **moderator** → **admin**
- Admin panel to promote/demote/delete users
- Event management (staff with poster+ role can add/delete events)
- Ready to deploy on Render

## Setup

1. Copy `.env.example` to `.env` and fill in:
   - `MONGO_URI` (your MongoDB Atlas or Render Mongo connection string)
   - `SESSION_SECRET` (any long random string)

2. Install dependencies:
   ```bash
   npm install
   ```

3. Create the first admin user (run once in Mongo shell or Compass):
   ```js
   db.users.insertOne({
     name: "Admin",
     email: "admin@freedomchurch.net",
     password: "$2a$10$YourBcryptHashHere", // generate with bcrypt
     role: "admin",
     createdAt: new Date()
   })
   ```
   Or sign up normally then manually change the role in the database to `admin`.

4. Run locally:
   ```bash
   npm start
   ```

5. Deploy to Render:
   - New Web Service → connect repo or upload
   - Build: `npm install`
   - Start: `npm start`
   - Add environment variables from `.env`

## Roles

| Role       | Can do                                      |
|------------|---------------------------------------------|
| user       | Browse site, log in                         |
| poster     | Add / delete events                         |
| moderator  | Same as poster (expand later)               |
| admin      | Everything + manage all users & roles       |

## Next steps you can add

- Edit events (not just add/delete)
- Announcements, sermons, small groups
- Prayer request form that saves to DB
- Member directory (opt-in)
- Email notifications

All set for a full church community platform.
