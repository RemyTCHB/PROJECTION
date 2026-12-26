#!/bin/sh
# Bundle the two libraries the page uses into vendor/ (run after changing their versions: npm i && sh tools/vendor.sh).
cd "$(dirname "$0")/.."
echo "export { render, createContext } from 'preact'; export * from 'preact/hooks'; export { html } from 'htm/preact';" | npx esbuild --bundle --minify --format=esm --legal-comments=none --outfile=vendor/ui.js
echo "export { initializeApp } from 'firebase/app'; export { getAuth, onAuthStateChanged, signInWithPopup, signInWithCredential, GoogleAuthProvider, signOut, connectAuthEmulator } from 'firebase/auth'; export { getFirestore, connectFirestoreEmulator, collection, doc, onSnapshot, setDoc, deleteField, getDocs, query, orderBy, limit, where } from 'firebase/firestore';" | npx esbuild --bundle --minify --format=esm --legal-comments=none --outfile=vendor/firebase.js
