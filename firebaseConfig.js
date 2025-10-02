// firebaseConfig.js
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// YOUR ACTUAL FIREBASE CONFIGURATION OBJECT GOES HERE
const firebaseConfig = {
  apiKey: "AIzaSyAL6xa7hulmHPp9Q9TYK96smIz8_5TM8D8", // Your actual key
  authDomain: "nourish-navigator-803cd.firebaseapp.com", // Your actual domain
  projectId: "nourish-navigator-803cd", // Your actual project ID
  storageBucket: "nourish-navigator-803cd.firebasestorage.app", // Your actual storage bucket
  messagingSenderId: "264143167332", // Your actual sender ID
  appId: "1:264143167332:web:e3ceb52ebab4acbe9d2471", // Your actual app ID
  measurementId: "G-FD7M1HV0JE" // Your actual measurement ID (optional, but include if present)
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// Export these initialized services so App.js can use them
export { db, auth, app };