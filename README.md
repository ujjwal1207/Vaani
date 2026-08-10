Vaani - Real-Time Communication and Translation Platform

📖 Overview
Vaani is a full-stack web application designed to break down language barriers and enhance accessibility in real-time communication. It provides seamless video and audio calling with live voice-to-voice translation, transcription, and text chat functionalities.

The platform is built with a modern tech stack, leveraging WebRTC for peer-to-peer communication and Google Cloud AI for powerful speech and translation capabilities. It's an ideal solution for connecting users who speak different languages or for providing assistive communication tools for individuals with hearing or speech impairments.

✨ Key Features
Real-Time Voice Translation: Speak in your native language and have the other person hear it in theirs, almost instantly.

Live Transcription: Get a real-time text transcript of the conversation, displayed directly on the call screen [cite: ujjwal1207/vani/Vani-2cc9385397b4d0adfe9b12c9864804579d0f4fda/client/src/components/VideoCallComponents/TranscriptOverlay.jsx].

Live Translation Overlay: See the original transcription and its live translation on the screen [cite: ujjwal1207/vani/Vani-2cc9385397b4d0adfe9b12c9864804579d0f4fda/client/src/components/VideoCallComponents/TranslationOverlay.jsx].

Video & Audio Calling: High-quality, browser-based video and audio calls powered by WebRTC.

User Authentication: Secure user registration and login system using JWT [cite: ujjwal1207/vani/Vani-2cc9385397b4d0adfe9b12c9864804579d0f4fda/server/controllers/auth.js].

Contact Management: See a list of online users to easily initiate calls [cite: ujjwal1207/vani/Vani-2cc9385397b4d0adfe9b12c9864804579d0f4fda/client/src/pages/Users.jsx].

Language Preferences: Users can set and update their preferred language for translations [cite: ujjwal1207/vani/Vani-2cc9385397b4d0adfe9b12c9864804579d0f4fda/client/src/components/LanguagePreferences.jsx].

🛠️ Tech Stack
The project is structured as a monorepo with a separate client (frontend) and server (backend).

Frontend (client)
Core: React.js, Vite

Routing: React Router

Styling: Tailwind CSS

API Communication: Axios

Real-time: Socket.IO Client

Backend (server)
Core: Node.js, Express.js

Database: MongoDB with Mongoose

Authentication: JSON Web Tokens (JWT), Bcrypt.js, Google Sign-In (Google Identity Services)

Real-time: Socket.IO

Cloud Services (all Google Cloud):

Cloud Speech-to-Text: transcription and live captions (server/utils/speechToTextModule.js, server/socket/streamingAudioHandler.js).

Cloud Text-to-Speech: spoken translation playback (server/utils/textToSpeechModule.js).

Cloud Translation: text and message translation (server/utils/translator.js).

Credentials for all three resolve through server/config/googleCloud.js.

🚀 Getting Started
Prerequisites
Node.js (v20 recommended — see server/package.json engines)

npm or yarn

MongoDB (a local instance or a MongoDB Atlas cluster)

A Google Cloud project with a service account, and these APIs enabled: Cloud Translation, Cloud Speech-to-Text, Cloud Text-to-Speech.

Optionally, a Google OAuth 2.0 Web client id if you want Google Sign-In.

Installation & Setup
Clone the repository:

git clone [https://github.com/ujjwal1207/vaaani.git](https://github.com/ujjwal1207/vaaani.git)
cd vaaani

Setup the Backend (server):

cd server
npm install
cp .env.example .env

Fill in the required environment variables in the .env file (see below).

Setup the Frontend (client):

cd ../client
npm install
cp .env.example .env

Update VITE_API_URL in the .env file to point to your backend server's address.

Environment Variables
You will need to create a .env file in both the client and server directories.

Both directories ship a .env.example listing every variable the code actually
reads — copy those and fill in the blanks. The essentials:

server/.env
# Server Configuration
NODE_ENV=development
PORT=2000
JWT_SECRET=your_super_secret_jwt_key

# MongoDB Connection
MONGO_URI=mongodb://localhost:27017/vani

# Google Cloud AI — REQUIRED for translation, speech-to-text and
# text-to-speech. Pick one:
#   A) absolute path to a service-account key file
GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/service-account-key.json
#   B) the key file's JSON inline (takes priority when both are set)
# GOOGLE_CLOUD_CREDENTIALS_JSON={"type":"service_account","project_id":"..."}

# Google Sign-In (optional — the button is hidden when unset).
# OAuth 2.0 "Web application" client id from the Google Cloud console, with
# http://localhost:5173 listed under "Authorized JavaScript origins".
# No redirect URI is needed: this uses the Identity Services ID-token flow.
GOOGLE_CLIENT_ID=your_client_id.apps.googleusercontent.com

# CORS Configuration
# Deployed frontend origins only, comma-separated. Leave empty for local dev —
# localhost:5173/5174 and the 127.0.0.1 equivalents are always allowed.
ALLOWED_ORIGINS=

# Socket.IO Configuration
SOCKET_PING_TIMEOUT=30000
SOCKET_PING_INTERVAL=25000

# Presence: how long a heartbeat stays trustworthy before a user reads as
# offline. Must stay well above the 60s socket heartbeat.
PRESENCE_STALE_MS=180000

client/.env
VITE_API_URL=http://localhost:2000

# Must be the SAME client id as GOOGLE_CLIENT_ID above.
VITE_GOOGLE_CLIENT_ID=your_client_id.apps.googleusercontent.com

Running the Application
Start the backend server:
Navigate to the server directory.

npm run dev

The server should now be running on the port specified in your .env file (e.g., http://localhost:2000).

Start the frontend client:
In a new terminal, navigate to the client directory.

npm run dev

The React application will start, and you can access it in your browser at http://localhost:5173.

🌐 Deployment
There are no checked-in deployment configs — the backend's start command
(`node app.js`) and Node version come from server/package.json, and most hosts
detect a Vite build automatically.

Whatever you deploy to, set the environment variables in that service's
dashboard. Two are easy to miss:

- ALLOWED_ORIGINS (server) must list your deployed frontend origin(s),
  comma-separated. There is no hardcoded fallback, so leaving it unset in
  production blocks every browser request.
- VITE_API_URL (client) must point at the deployed backend, otherwise the app
  falls back to http://localhost:2000.

If you deploy the frontend to a static host, add a SPA fallback so a refresh on
/dashboard doesn't 404. On Vercel that's a client/vercel.json containing:

{ "rewrites": [{ "source": "/(.*)", "destination": "/" }] }
