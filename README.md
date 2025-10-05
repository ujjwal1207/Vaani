Vaani - Real-Time Communication and Translation Platform

📖 Overview
Vaani is a full-stack web application designed to break down language barriers and enhance accessibility in real-time communication. It provides seamless video and audio calling with live voice-to-voice translation, transcription, and text chat functionalities.

The platform is built with a modern tech stack, leveraging WebRTC for peer-to-peer communication and Microsoft Azure AI Services for powerful speech and translation capabilities. It's an ideal solution for connecting users who speak different languages or for providing assistive communication tools for individuals with hearing or speech impairments.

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

Authentication: JSON Web Tokens (JWT), Bcrypt.js

Real-time: Socket.IO

Cloud Services:

Microsoft Azure Cognitive Services for Speech: For Speech-to-Text and Text-to-Speech [cite: ujjwal1207/vani/Vani-2cc9385397b4d0adfe9b12c9864804579d0f4fda/server/utils/speechToTextModule.js, ujjwal1207/vani/Vani-2cc9385397b4d0adfe9b12c9864804579d0f4fda/server/utils/textToSpeechModule.js].

Microsoft Azure Translator: For text translation [cite: ujjwal1207/vani/Vani-2cc9385397b4d0adfe9b12c9864804579d0f4fda/server/utils/translator.js].

🚀 Getting Started
Prerequisites
Node.js (v18 or later recommended)

npm or yarn

MongoDB (a local instance or a MongoDB Atlas cluster)

A Microsoft Azure account with active subscriptions for Speech and Translator services.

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

Update the VITE_API_BASE_URL in the .env file to point to your backend server's address.

Environment Variables
You will need to create a .env file in both the client and server directories.

server/.env
# Azure Translator Configuration
AZURE_TRANSLATOR_KEY=your_azure_translator_key_here
AZURE_TRANSLATOR_REGION=your_azure_translator_region_here
AZURE_TRANSLATOR_ENDPOINT=[https://api.cognitive.microsofttranslator.com/](https://api.cognitive.microsofttranslator.com/)

# Microsoft Azure Speech to Text Configuration
AZURE_SPEECH_KEY=your_azure_speech_key_here
AZURE_SPEECH_REGION=your_azure_speech_region_here
AZURE_SPEECH_ENDPOINT=https://your_azure_speech_endpoint_here

# Server Configuration
NODE_ENV=development
PORT=2000
JWT_SECRET=your_super_secret_jwt_key
JWT_EXPIRY=86400000

# MongoDB Connection
MONGO_URI=mongodb://localhost:27017/vani

# CORS Configuration
ALLOWED_ORIGINS=http://localhost:5173

# Socket.IO Configuration
SOCKET_PING_TIMEOUT=30000
SOCKET_PING_INTERVAL=25000

# Logging Configuration
LOG_LEVEL=info

client/.env
VITE_API_BASE_URL=http://localhost:2000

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
The repository contains configuration files for easy deployment:

Backend (Render): The server/render.yaml file is configured for deploying the Node.js backend on Render.

Frontend (Vercel): The client/vercel.json file is set up for deploying the React frontend on Vercel.

Remember to set the environment variables in your respective deployment service's dashboard to match your production setup.
