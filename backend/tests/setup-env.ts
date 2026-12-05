// Test harness: unit tests run with NODE_ENV=test (enables the mock TTS provider and other test-only paths).
process.env.NODE_ENV = 'test';
// Never start the real WhisperX worker in unit tests: it loads PyTorch (gigabytes per
// process) and its child process keeps the test runner from exiting. The local .env
// enables it for the app; dotenv does not override variables that are already set.
// Set WHISPERX_TEST=1 to run tests against the real aligner on purpose.
if (process.env.WHISPERX_TEST !== '1') {
  process.env.WHISPERX_ENABLED = 'false';
}
