import { createClient } from '@libsql/client'

// Hardcoding Turso credentials directly to match Supabase architecture 
// since custom Vite/Electron env loading from public/Credentials.env isn't mapped to process.env in the DOM.
const TURSO_DATABASE_URL = 'libsql://orbit-resources-fetcher-tijil-das.aws-ap-south-1.turso.io';
const TURSO_AUTH_TOKEN = 'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3NzU1NDQ2ODgsImlkIjoiMDE5ZDY2YjEtODAwMS03ZDI0LTgzNTYtMGMyN2QzNDA3ZDAyIiwicmlkIjoiYWQ4ZGE5MjItZjExZC00NGEzLWIxNjctY2RiYzU0MjM1NDYyIn0.25mXKlImOoRgC1f_2atzNQpTYcI8sh0qbYXjmwtX17Gzr085XG5scIqcsF_k6VRxlnsjAcAkdTNRcyDQl-ARCA';

const turso = createClient({
  url: TURSO_DATABASE_URL,
  authToken: TURSO_AUTH_TOKEN,
})

export default turso