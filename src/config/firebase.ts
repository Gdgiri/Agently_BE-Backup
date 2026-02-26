
import * as admin from 'firebase-admin';
import dotenv from 'dotenv';

dotenv.config();

// Initialize Firebase Admin
// Ideally, set GOOGLE_APPLICATION_CREDENTIALS environment variable to the path of your service account key file.
// Or you can explicitly pass the credentials object here if you prefer.

if (!admin.apps.length) {
    try {
        admin.initializeApp({
            credential: admin.credential.applicationDefault(),
            // If you want to use a specific file path from .env:
            // credential: admin.credential.cert(require(process.env.FIREBASE_SERVICE_ACCOUNT_PATH!)),
        });
        console.log('Firebase Admin Initialized');
    } catch (error) {
        console.error('Firebase Admin Initialization Error:', error);
    }
}

export const firebaseAdmin = admin;
