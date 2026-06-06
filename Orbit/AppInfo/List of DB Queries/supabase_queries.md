# Supabase Queries Index

This document lists all Supabase queries used across the Orbit application stack. 

The application interacts with Supabase using the authenticated client created via `supabaseWithJwt` or `userSupabase` (which enforces Row-Level Security using user JWTs) and through direct REST API endpoints.

---

## 1. Users Table (`users`)

This table stores core user metadata including onboarding gates and approval settings.

### Consolidated Onboarding Fetch
- **File:** [usePublisherGate.js](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/hooks/usePublisherGate.js)
- **Purpose:** Consolidated select query to sequentially resolve publisher gates on page enter.
- **Query:**
  ```javascript
  const { data, error } = await db
    .from('users')
    .select(`
      id, name, email, publisher_approval,
      publisher_tokens ( user_id ),
      publisher_profile ( publisher_id )
    `)
    .eq('id', uid)
    .maybeSingle();
  ```

### Approve Publisher Note
- **File:** [usePublisherGate.js](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/hooks/usePublisherGate.js)
- **Purpose:** Updating the `publisher_approval` flag once a user reviews and signs off on publishing guidelines.
- **Query:**
  ```javascript
  const { error } = await db
    .from('users')
    .update({ publisher_approval: true })
    .eq('id', uid);
  ```

### Change Publisher Name
- **File:** [usePublisherGate.js](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/hooks/usePublisherGate.js)
- **Purpose:** Synchronizes name changes from the publisher details form into the central users directory.
- **Query:**
  ```javascript
  const { error: nameError } = await db
    .from('users')
    .update({ name: publisherName.trim() })
    .eq('id', uid);
  ```

### Update Profile Display Name
- **File:** [Settings.jsx](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/components/Settings.jsx)
- **Purpose:** Direct profile name edit updates triggered from the Settings panel.
- **Query:**
  ```javascript
  const { error: profileError } = await db
    .from('users')
    .upsert({ 
        id: userId, 
        name: newName,
        email: authSession.user.email
    }, { onConflict: 'id' });
  ```

### Load Authenticated Profile
- **File:** [App.jsx](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/App.jsx)
- **Purpose:** Reading user profile settings on app boot.
- **Query:**
  ```javascript
  const { data: profile, error } = await db
    .from('users')
    .select('*')
    .eq('id', authSession.user.id)
    .single();
  ```

### Create Initial Onboarding Profile
- **File:** [App.jsx](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/App.jsx)
- **Purpose:** Triggered if a boot fetch returns zero rows, automatically creating a default profile for the online user account.
- **Query:**
  ```javascript
  const { data: createdProfile } = await db
    .from('users')
    .upsert({
      id: authSession.user.id,
      name: authSession.user.user_metadata?.full_name || authSession.user.email?.split('@')[0] || 'Orbit User',
      email: authSession.user.email
    })
    .select()
    .single();
  ```

### Realtime Profile Watcher
- **File:** [App.jsx](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/App.jsx)
- **Purpose:** Establishes a live PostgreSQL subscription to sync profile state changes.
- **Query:**
  ```javascript
  const channel = supabase
    .channel('profile-changes')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'users',
      filter: `id=eq.${authSession.user.id}`
    }, (payload) => {
      setAuthProfile(prev => ({ ...prev, ...payload.new }));
    })
    .subscribe();
  ```

### Broadcast Publisher Notification
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Fetching the publisher name in the main process to compile the Nostr publish alert body.
- **Query:**
  ```javascript
  const { data: profile } = await userSupabase
      .from('users')
      .select('name')
      .eq('id', publisherId)
      .single();
  ```

### Batch User ID Name Lookup (REST)
- **File:** [userNameFetcher.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/userNameFetcher.cjs)
- **Purpose:** High-performance direct HTTP REST endpoint query to resolve arrays of user IDs into active names in a single batch.
- **Query:**
  ```javascript
  const url = `${SUPABASE_URL}/rest/v1/users?select=id,name&id=in.(${inList})`;
  const resp = await fetch(url, {
      headers: {
          'apikey':        ANON_KEY,
          'Authorization': `Bearer ${ANON_KEY}`,
      },
  });
  ```

---

## 2. Publisher Profiles Table (`publisher_profile`)

Stores the detailed description and region tags for users registered as resource publishers.

### Check Onboarding Details Row
- **File:** [usePublisherGate.js](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/hooks/usePublisherGate.js)
- **Purpose:** Checks if a details row exists before letting the user navigate to publish.
- **Query:**
  ```javascript
  const { data: pubProfile } = await db
    .from('publisher_profile')
    .select('publisher_id')
    .eq('publisher_id', uid)
    .maybeSingle();
  ```

### Complete Publisher Profile Form
- **File:** [usePublisherGate.js](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/hooks/usePublisherGate.js)
- **Purpose:** Registering publisher profile metadata on details form completion.
- **Query:**
  ```javascript
  const { error: upsertError } = await db
    .from('publisher_profile')
    .upsert(
      { publisher_id: uid, description: description || null, region: region || null },
      { onConflict: 'publisher_id' }
    );
  ```

### Load Publisher Card Details
- **File:** [PublisherInfoPanel.jsx](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/components/PublisherInfoPanel.jsx)
- **Purpose:** Reads descriptive profile notes for display inside the Resource Library catalog.
- **Query:**
  ```javascript
  const { data, error } = await db
      .from('publisher_profile')
      .select('description, region')
      .eq('publisher_id', publisherId)
      .maybeSingle();
  ```

---

## 3. Resources Table (`resources_orl`)

Manages the resource repository containing public study books, planners, and syllabus catalogs.

### Register Published Resource
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Inserts metadata representing a newly shared public file.
- **Query:**
  ```javascript
  const { data: resourceData, error: insertError } = await userSupabase
      .from('resources_orl')
      .insert({
          publisher_id: publisherId,
          title: title.trim(),
          description: description?.trim() || null,
          drive_id: driveFileId,
          category: category,
          resource_tags: tags
      })
      .select('id')
      .single();
  ```

### Rollback Failed Uploads
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Deletes register rows if subsequent thumbnail uploads throw network failures.
- **Query:**
  ```javascript
  await userSupabase
      .from('resources_orl')
      .delete()
      .eq('id', uuid);
  ```

---

## 4. Resource Events Table (`resource_events`)

Stores anonymized resource analytics events for download/open counts.

### Track Resource Downloads
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Log event logs inside the global analytics cloud stream.
- **Query:**
  ```javascript
  const { error } = await userSupabase
      .from('resource_events')
      .insert({ user_id: userId, resource_id: resourceId, event_type: eventType });
  ```

---

## 5. Publisher Tokens Table (`publisher_tokens`)

Tracks active OAuth tokens authorizing connection to a user's publisher Google Drive directory.

### Connect Google Drive (Initial OAuth Upsert)
- **File:** [driveAuth.js](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/utils/driveAuth.js)
- **Purpose:** Stores or updates newly obtained Google OAuth tokens for the authenticated publisher.
- **Query:**
  ```javascript
  const { error: upsertError } = await db
    .from('publisher_tokens')
    .upsert(
      {
        user_id: session.user.id,
        drive_access_token: access_token,
        ...(refresh_token ? { drive_refresh_token: refresh_token } : {}),
        token_expiry: expiresAt.toISOString(),
        updated_at: new Date().toISOString()
      },
      { onConflict: 'user_id' }
    );
  ```

### Pre-flight Drive Access Check
- **File:** [driveAuth.js](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/utils/driveAuth.js)
- **Purpose:** Fast pre-flight check in the frontend hook before starting a resource upload sequence.
- **Query:**
  ```javascript
  const { data } = await db
      .from('publisher_tokens')
      .select('drive_access_token')
      .eq('user_id', uid)
      .maybeSingle();
  ```

### Validate Publisher OAuth Credentials
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Main process queries Supabase to resolve and validate Google OAuth tokens for the active publisher ID.
- **Query:**
  ```javascript
  const { data: dbTokens } = await userSupabase
      .from('publisher_tokens')
      .select('drive_access_token, drive_refresh_token, token_expiry')
      .eq('user_id', publisherId)
      .maybeSingle();
  ```

### Sync Auto-Refreshed OAuth Tokens
- **File:** [main.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/main.cjs)
- **Purpose:** Updates access token and token expiry date in Supabase when Google auto-refreshes the OAuth credentials.
- **Query:**
  ```javascript
  await userSupabase
      .from('publisher_tokens')
      .update({
          drive_access_token: tokens.access_token,
          token_expiry: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null,
          ...(tokens.refresh_token ? { drive_refresh_token: tokens.refresh_token } : {})
      })
      .eq('user_id', publisherId);
  ```
