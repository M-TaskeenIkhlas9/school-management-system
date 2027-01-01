/**
 * How to reach MySQL (DB_* settings), shared by the pool and the migrations.
 *
 * MySQL 8 never takes a password in the clear: it is sent over TLS, or encrypted with a key the server
 * hands out. Accepting that key is fine when nobody can stand between us and the database: on this
 * computer, or on a private network we say we trust (DB_TRUST_NETWORK, used by docker-compose.prod.yml).
 * For a database anywhere else, use DB_SSL.
 */
import "dotenv/config";
import fs from "node:fs";

const THIS_COMPUTER = new Set(["localhost", "127.0.0.1", "::1"]);

export function dbConfig(env = process.env) {
  const host = env.DB_HOST || "localhost";
  const security =
    env.DB_SSL === "true"
      ? // With a certificate authority of our own, its signature is enough; otherwise check the name too.
        { ssl: env.DB_SSL_CA ? { ca: fs.readFileSync(env.DB_SSL_CA, "utf8") } : { verifyIdentity: true } }
      : { allowPublicKeyRetrieval: THIS_COMPUTER.has(host) || env.DB_TRUST_NETWORK === "true" };
  return {
    host,
    port: Number(env.DB_PORT) || 3306,
    user: env.DB_USER || "root",
    password: env.DB_PASSWORD || "",
    ...security,
  };
}
