// Public client configuration. Everything here is safe to ship to browsers:
// the anon key only works within Row Level Security, and the Firebase web
// config is public by design. Secrets live in .secret/ and Supabase secrets.
window.ABRAK_CONFIG = {
  supabaseUrl: "https://gykhszwhtimewlwojgzx.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd5a2hzendodGltZXdsd29qZ3p4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2ODkzNzAsImV4cCI6MjExMTI2NTM3MH0.ARE6njcKs28ITHg8DpXhsT6yn9HwrinFOXCRWSG_-cg",
  firebase: {
    apiKey: "AIzaSyA4LS0yzfirdPj6namBSovb984vKdm1i4w",
    authDomain: "abrak-studio-site.firebaseapp.com",
    projectId: "abrak-studio-site",
    storageBucket: "abrak-studio-site.firebasestorage.app",
    messagingSenderId: "882895803627",
    appId: "1:882895803627:web:421e3987e3f5148d231aae"
  },
  // Optional: Firebase Console > Cloud Messaging > Web Push certificates.
  vapidKey: ""
};
