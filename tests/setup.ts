import "dotenv/config";

/**
 * Point everything at the test schema before any module reads DATABASE_URL.
 * The tests exercise real SQL — index behaviour, transactions, FULLTEXT — so mocking the
 * database would only test the mock.
 */
if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
