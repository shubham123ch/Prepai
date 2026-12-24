# PrepAI — Firebase, Firestore & Storage Design

## 1. Document Conventions
Every top-level and subcollection document includes:
- `id`: string
- `createdAt`: Firestore Timestamp (server-generated)
- `updatedAt`: Firestore Timestamp (server-generated)
- `createdBy`: string (UID or `"system"`)
- `status`: string enum (e.g., `active`, `processing`, `ready`, `failed`, `archived`)
- `version`: integer (starts at `1`)

Use subcollections for unbounded collections; paginate list queries (`limit` + cursor). Avoid large binary blobs or full chat transcripts inside parent documents.

## 2. Firestore Collections

### User Management
```text
users/{userId}
users/{userId}/preferences/{preferenceId}
users/{userId}/enrollments/{enrollmentId}
users/{userId}/studySessions/{sessionId}
users/{userId}/progress/{topicId}
users/{userId}/bookmarks/{bookmarkId}
users/{userId}/studyPlans/{planId}
users/{userId}/revisionTasks/{taskId}
```

### Examination & Syllabus
```text
exams/{examId}
exams/{examId}/stages/{stageId}
syllabuses/{syllabusId}
syllabuses/{syllabusId}/subjects/{subjectId}
subjects/{subjectId}/chapters/{chapterId}
chapters/{chapterId}/topics/{topicId}
uploadedDocuments/{documentId}
syllabusChunks/{chunkId}           # Includes embedding vector + examId/syllabusId/topicId for KNN pre-filtering
```

### AI-Generated Learning Content
```text
generatedNotes/{noteId}
generatedFlashcards/{flashcardId}
generatedQuestions/{questionId}
contentVersions/{versionId}
```

### Quizzes & Mock Tests
```text
quizzes/{quizId}
quizzes/{quizId}/questions/{questionId}
users/{userId}/quizAttempts/{attemptId}
users/{userId}/quizAttempts/{attemptId}/responses/{responseId}
```

### AI Conversations (Text Tutor)
```text
aiConversations/{conversationId}
aiConversations/{conversationId}/messages/{messageId}
```

### Voice Sessions (Gemini Live)
```text
voiceSessions/{sessionId}
voiceSessions/{sessionId}/consents/{consentId}
voiceSessions/{sessionId}/transcripts/{transcriptId}
voiceSessions/{sessionId}/recordings/{recordingId}
voiceUsage/{usageId}
```

### Administration
```text
adminUsers/{userId}
contentReviewQueue/{itemId}
systemConfiguration/{configId}
```

## 3. Cloud Storage Paths
```text
users/{userId}/syllabus-uploads/{documentId}/{filename}
users/{userId}/generated-notes/{noteId}/{filename}
users/{userId}/exports/{exportId}/{filename}
users/{userId}/voice-recordings/{sessionId}/{recordingId}.pcm
exams/{examId}/public-content/{assetId}/{filename}
```
- **Private by default.** Never issue permanent public URLs for private voice recordings.
- Validate MIME types (`application/pdf`, `docx`, `pptx`, `text/plain`, `image/png`, `image/jpeg`, `audio/*`) and file sizes (`UPLOAD_MAX_FILE_SIZE_MB=50`).
- Use short-lived signed URLs for authorized playback/download and enforce real object deletion on user deletion/retention expiry.

## 4. Security Rules & Emulator Testing
- `firestore.rules` starts **deny-by-default** (`allow read, write: if false;`).
- Users may read/write only their own private paths (`request.auth.uid == userId`), cannot mutate `ownerId`/`createdBy`, and cannot touch `adminUsers`, `contentReviewQueue`, or `systemConfiguration`.
- Public exam catalog docs are readable only when `status == 'published'` and writable only by verified admins / backend Admin SDK.
- Backend FastAPI uses Firebase Admin SDK and **must explicitly verify ownership and roles** on every endpoint.
- Local testing uses the Firebase Emulator Suite (`auth:9099`, `firestore:8080`, `storage:9199`, `ui:4000`).
