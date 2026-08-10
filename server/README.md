# Vani Backend

Node/Express + Socket.IO backend for the Vani chat application.

## Features

- Real-time chat and WebRTC signalling over Socket.IO
- User authentication (JWT, plus Google Sign-In)
- Message and speech translation via Google Cloud (Translation, Speech-to-Text, Text-to-Speech)
- Socket-driven presence (see `utils/presence.js`)

## Setup Instructions

1. Clone this repository
2. Install dependencies:
   ```
   npm install
   ```
3. Configure your environment variables by renaming `.env.example` to `.env` and updating the values
4. Start the development server:
   ```
   npm run dev
   ```
5. For production:
   ```
   npm start
   ```

## Environment Variables

Make sure to set these in your `.env` file:

- `NODE_ENV` - Set to 'development' or 'production'
- `PORT` - The port to run the server on (default: 2000)
- `JWT_SECRET` - Secret key for JWT authentication
- `JWT_EXPIRY` - JWT token expiry time in milliseconds
- `MONGO_URI` - MongoDB connection string
- `ALLOWED_ORIGINS` - Comma-separated list of allowed CORS origins

## API Endpoints

- `POST /api/auth/register` - Register a new user
- `POST /api/auth/login` - Login existing user
- `GET /api/chat` - Get chat history
- `POST /api/chat` - Send a new message
- `POST /api/translator` - Translate text

## Socket Events

- `connection` - Client connected
- `disconnect` - Client disconnected
- `join` - Join a chat room
- `chat message` - New chat message
- `typing` - User is typing 