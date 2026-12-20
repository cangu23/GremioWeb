-- Performance indexes for hot queries (SystemLog, RefreshToken, DirectMessage, Comment, User, Guild, PlatformSubscription)
CREATE INDEX IF NOT EXISTS "SystemLog_message_createdAt_idx" ON "SystemLog"("message", "createdAt");
CREATE INDEX IF NOT EXISTS "SystemLog_createdAt_idx" ON "SystemLog"("createdAt");
CREATE INDEX IF NOT EXISTS "RefreshToken_userId_idx" ON "RefreshToken"("userId");
CREATE INDEX IF NOT EXISTS "RefreshToken_expiresAt_idx" ON "RefreshToken"("expiresAt");
CREATE INDEX IF NOT EXISTS "DirectMessage_senderId_receiverId_createdAt_idx" ON "DirectMessage"("senderId", "receiverId", "createdAt");
CREATE INDEX IF NOT EXISTS "DirectMessage_senderId_createdAt_idx" ON "DirectMessage"("senderId", "createdAt");
CREATE INDEX IF NOT EXISTS "DirectMessage_receiverId_createdAt_idx" ON "DirectMessage"("receiverId", "createdAt");
CREATE INDEX IF NOT EXISTS "Comment_userId_idx" ON "Comment"("userId");
CREATE INDEX IF NOT EXISTS "User_status_idx" ON "User"("status");
CREATE INDEX IF NOT EXISTS "Guild_isSuspended_idx" ON "Guild"("isSuspended");
CREATE INDEX IF NOT EXISTS "PlatformSubscription_status_currentPeriodEnd_idx" ON "PlatformSubscription"("status", "currentPeriodEnd");

-- Ensure deleting a User cascades cleanly to VTuberProfile and StreamerProfile
ALTER TABLE "VTuberProfile" DROP CONSTRAINT IF EXISTS "VTuberProfile_userId_fkey";
ALTER TABLE "VTuberProfile" ADD CONSTRAINT "VTuberProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StreamerProfile" DROP CONSTRAINT IF EXISTS "StreamerProfile_userId_fkey";
ALTER TABLE "StreamerProfile" ADD CONSTRAINT "StreamerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
