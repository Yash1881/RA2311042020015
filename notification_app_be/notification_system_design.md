# Notification System Design

## Stage 1

### REST API Design for Campus Notification Platform

#### Core Actions the Platform Should Support
- Fetch all notifications for a logged-in student
- Mark a notification as read
- Mark all notifications as read
- Delete a notification
- Get unread notification count
- Real-time notification delivery

#### REST API Endpoints

##### GET /api/notifications
Fetch all notifications for the logged-in student.

Headers:
Authorization: Bearer <token>
Content-Type: application/json

Response:
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "type": "Placement",
      "message": "Google is hiring!",
      "isRead": false,
      "createdAt": "2026-04-22T17:51:30Z"
    }
  ],
  "unreadCount": 5
}

##### GET /api/notifications/unread/count
Get count of unread notifications.

Response:
{
  "success": true,
  "unreadCount": 5
}

##### PATCH /api/notifications/:id/read
Mark a specific notification as read.

Response:
{
  "success": true,
  "message": "Notification marked as read"
}

##### PATCH /api/notifications/read-all
Mark all notifications as read.

Response:
{
  "success": true,
  "message": "All notifications marked as read"
}

##### DELETE /api/notifications/:id
Delete a specific notification.

Response:
{
  "success": true,
  "message": "Notification deleted"
}

#### Real-Time Notification Mechanism
Use WebSockets (via Socket.io) for real-time delivery.

- On login, client connects to WebSocket server with auth token
- Server maps studentID to socket connection
- When a new notification is created, server emits to the specific student's socket
- Client receives and displays notification instantly without polling

Flow:
Client connects to WebSocket Server (authenticated)
Server emits notification event with data to Client

---

## Stage 2

### Database Selection: PostgreSQL

Why PostgreSQL:
- Notifications have structured, relational data (studentID, type, message, timestamps)
- We need complex queries (filter by type, date range, read status)
- ACID compliance ensures no notification is lost
- Supports indexing well for high-volume reads

#### DB Schema

CREATE TABLE students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  roll_no VARCHAR(50) UNIQUE NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('Placement', 'Event', 'Result')),
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

#### Problems as Data Volume Increases
- Slow queries: SELECT * without indexes becomes full table scan at millions of rows
- High DB load: Every page load hits DB directly
- Storage bloat: Old notifications pile up with no archival strategy
- Connection exhaustion: Too many concurrent DB connections under load

#### Solutions
- Add composite indexes on (student_id, is_read, created_at)
- Introduce Redis caching layer for unread counts
- Archive notifications older than 6 months to cold storage
- Use connection pooling (pg-pool)

#### SQL Queries

-- Fetch all notifications for a student
SELECT * FROM notifications
WHERE student_id = $1
ORDER BY created_at DESC;

-- Fetch unread notifications for a student
SELECT * FROM notifications
WHERE student_id = $1 AND is_read = FALSE
ORDER BY created_at DESC;

-- Mark notification as read
UPDATE notifications
SET is_read = TRUE
WHERE id = $1 AND student_id = $2;

-- Get unread count
SELECT COUNT(*) FROM notifications
WHERE student_id = $1 AND is_read = FALSE;

---

## Stage 3

### Query Analysis

#### Original Query
SELECT * FROM notifications
WHERE studentID = 1042 AND isRead = false
ORDER BY createdAt DESC;

#### Why Is It Slow?
At 50,000 students and 5,000,000 notifications:
- No index on (studentID, isRead) means PostgreSQL does a full table scan
- SELECT * fetches all columns unnecessarily
- 5M rows scanned to find one student's unread notifications

#### Fix

-- Add composite index
CREATE INDEX idx_notifications_student_read_time
ON notifications(student_id, is_read, created_at DESC);

-- Optimized query
SELECT id, type, message, created_at
FROM notifications
WHERE student_id = 1042 AND is_read = FALSE
ORDER BY created_at DESC;

#### Should We Add Indexes on Every Column?
No. The other developer's advice is incorrect.
- Indexes speed up reads but slow down writes (INSERT/UPDATE)
- Every index consumes extra disk space
- For a notifications table with heavy inserts, indexing every column degrades write performance
- Only index columns used in WHERE, ORDER BY, or JOIN clauses

#### Query: Students Who Got Placement Notification in Last 7 Days

SELECT DISTINCT student_id
FROM notifications
WHERE type = 'Placement'
AND created_at >= NOW() - INTERVAL '7 days';

---

## Stage 4

### Caching Strategy for Notifications

#### Problem
Notifications fetched on every page load causes DB to be overwhelmed.

#### Solution: Redis Cache with Cache-Aside Pattern

How it works:
1. On page load, check Redis for student's notifications
2. If cache hit: return cached data instantly
3. If cache miss: fetch from DB, store in Redis with TTL of 5 minutes, return data
4. On new notification: invalidate that student's cache key

Flow:
Request -> Check Redis
  - HIT  -> Return cached notifications
  - MISS -> Query DB -> Store in Redis (TTL: 5min) -> Return

#### Tradeoffs

Redis Cache-Aside:
- Pros: Fast reads, reduces DB load
- Cons: Slight staleness up to TTL

No Cache:
- Pros: Always fresh data
- Cons: DB overloaded at scale

Full Page Cache:
- Pros: Simplest implementation
- Cons: Cannot personalize per student

Polling every 30s:
- Pros: Simple real-time approximation
- Cons: Still hits DB frequently

Recommended: Redis cache-aside plus WebSocket push for new notifications.
Cache handles read load. WebSocket ensures real-time delivery without polling.

---

## Stage 5

### Redesigning notify_all for Reliability

#### Problem with Current Implementation

function notify_all(student_ids: array, message: string):
  for student_id in student_ids:
    send_email(student_id, message)
    save_to_db(student_id, message)
    push_to_app(student_id, message)

Shortcomings:
- Sequential loop over 50,000 students is extremely slow
- If send_email fails for student 200, remaining 49,800 never get notified
- No retry mechanism for failed emails
- DB save and email are coupled causing inconsistency on failure
- No way to track which students received the notification

#### Should DB save and email happen together?
No. They should be decoupled.
- DB save should happen first and always succeed (source of truth)
- Email is a side effect that can fail and be retried independently
- Coupling them means a failed email could cause DB inconsistency

#### Redesigned Solution: Message Queue

function notify_all(student_ids: array, message: string):
  // Step 1: Save all notifications to DB in batch
  batch_save_to_db(student_ids, message)

  // Step 2: Push each student job to message queue
  for student_id in student_ids:
    queue.push({ student_id, message, type: "Placement" })

// Queue worker runs separately and handles failures:
function process_job(job):
  try:
    send_email(job.student_id, job.message)
    push_to_app(job.student_id, job.message)
    mark_as_delivered(job.student_id)
  catch error:
    queue.retry(job, max_retries=3, backoff=exponential)

Why this works:
- DB save is batched: fast and atomic
- Queue workers process emails in parallel: handles 50k students in seconds
- Failed emails are retried automatically up to 3 times
- DB and email are decoupled: DB is always source of truth
- If 200 emails fail midway, only those 200 are retried not all 50k

---

## Stage 6

### Priority Inbox Implementation

#### Approach
Priority is determined by:
1. Type weight: Placement (3) > Result (2) > Event (1)
2. Recency: More recent notifications rank higher within same type

#### Algorithm
Use sorting with a composite score formula:

score = (typeWeight * 1,000,000,000,000) + timestamp_unix_ms

This ensures type weight always dominates, with recency as tiebreaker.

Time complexity: O(n log n) for sorting
Space complexity: O(n)

For streaming new notifications, a max-heap maintains top-n efficiently in O(log k).

#### Weight Mapping
- Placement -> 3
- Result -> 2
- Event -> 1

See priority_inbox.js for full working implementation.