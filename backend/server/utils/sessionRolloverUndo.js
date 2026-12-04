export const validateRolloverUndo = ({
  currentSession,
  targetSession,
  expectedSha256,
  actualSha256,
}) => {
  if (!targetSession || currentSession !== targetSession) {
    return {
      allowed: false,
      message: 'The current session is no longer the session created by the latest rollover.',
    };
  }

  if (!expectedSha256 || expectedSha256 !== actualSha256) {
    return {
      allowed: false,
      message: 'Live data changed after the rollover. Revert was blocked to protect newer data.',
    };
  }

  return { allowed: true, message: '' };
};
