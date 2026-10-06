import { initializeApp } from 'firebase/app';

const firebaseConfig = {
  apiKey: 'AIzaSyB_HJctWpo34SeaZSa-cR6z2O6eDtFgP8w',
  authDomain: 'piano-service-ticketing.firebaseapp.com',
  projectId: 'piano-service-ticketing',
  storageBucket: 'piano-service-ticketing.firebasestorage.app',
  messagingSenderId: '434934827288',
  appId: '1:434934827288:web:0bb4b41727a4fb7f1d366d',
};

const app = initializeApp(firebaseConfig);

export default app;