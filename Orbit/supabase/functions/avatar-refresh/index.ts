import { createClient } from 'jsr:@supabase/supabase-js@2'
import { zipSync, strToU8 } from 'npm:fflate'

const INTERVAL_HOURS = 60
const RETENTION_MONTHS = 5
const PAGE_SIZE = 1000

const NETLIFY_SITE_ID = Deno.env.get('NETLIFY_SITE_ID')!
const NETLIFY_TOKEN = Deno.env.get('NETLIFY_ACCESS_TOKEN')!
const NETLIFY_SITE_NAME = Deno.env.get('NETLIFY_SITE_NAME')!

function getTimestampFilename(date: Date): string {
  return `refresh-${date.toISOString().slice(0, 16).replace(':', '-')}Z.json`
}

function parseTimestampFromFilename(filename: string): Date | null {
  const match = filename.match(/refresh-(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})Z\.json/)
  if (!match) return null
  return new Date(`${match[1]}:${match[2]}:00Z`)
}

async function getManifest(): Promise<{ files: string[] }> {
  try {
    const res = await fetch(
      `https://${NETLIFY_SITE_NAME}.netlify.app/manifest.json?nocache=${Date.now()}`
    )
    if (!res.ok) return { files: [] }
    return await res.json()
  } catch {
    return { files: [] }
  }
}

async function deployZipToNetlify(zipBuffer: Uint8Array): Promise<boolean> {
  const res = await fetch(
    `https://api.netlify.com/api/v1/sites/${NETLIFY_SITE_ID}/deploys`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${NETLIFY_TOKEN}`,
        'Content-Type': 'application/zip',
      },
      body: zipBuffer,
    }
  )
  return res.ok
}

Deno.serve(async (_req) => {
  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } }
    )

    const now = new Date()
    const since = new Date(now.getTime() - INTERVAL_HOURS * 60 * 60 * 1000).toISOString()
    const filename = getTimestampFilename(now)

    const entries: { uid: string; last_sign_in_at: string }[] = []
    let page = 1

    while (true) {
      const { data, error } = await supabase.auth.admin.listUsers({
        page,
        perPage: PAGE_SIZE,
      })

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500 })
      }

      const filtered = data.users
        .filter((u) => u.last_sign_in_at && u.last_sign_in_at >= since)
        .map((u) => ({ uid: u.id, last_sign_in_at: u.last_sign_in_at! }))

      entries.push(...filtered)

      if (data.users.length < PAGE_SIZE) break
      page++
    }

    const manifest = await getManifest()

    const cutoff = new Date(now)
    cutoff.setMonth(cutoff.getMonth() - RETENTION_MONTHS)

    const validFiles = manifest.files.filter((f) => {
      const ts = parseTimestampFromFilename(f)
      return ts && ts >= cutoff
    })

    const existingFileContents: Record<string, string> = {}

    await Promise.all(
      validFiles.map(async (f) => {
        try {
          const res = await fetch(
            `https://${NETLIFY_SITE_NAME}.netlify.app/${f}?nocache=${Date.now()}`
          )
          if (res.ok) {
            existingFileContents[f] = await res.text()
          }
        } catch {
          // skip files that fail to fetch
        }
      })
    )

    const updatedFiles = [filename, ...validFiles.filter((f) => f !== filename)]
    const updatedManifest = { files: updatedFiles }

    const zipEntries: Record<string, Uint8Array> = {
      'manifest.json': strToU8(JSON.stringify(updatedManifest, null, 2)),
      [filename]: strToU8(JSON.stringify(entries, null, 2)),
      'index.html': strToU8('<html></html>'),
    }

    for (const [name, content] of Object.entries(existingFileContents)) {
      if (name !== filename) {
        zipEntries[name] = strToU8(content)
      }
    }

    const zipBuffer = zipSync(zipEntries)
    const deployed = await deployZipToNetlify(zipBuffer)

    if (!deployed) {
      return new Response(JSON.stringify({ error: 'Netlify deploy failed' }), { status: 500 })
    }

    return new Response(JSON.stringify({ success: true, activeUsers: entries.length }), {
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 })
  }
})