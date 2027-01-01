// The email channel against a real (local) SMTP conversation: what a parent's mail server receives.
import net from "node:net";

let server;
let mails;
let refuse = null; // an SMTP reply to give instead of accepting the recipient
let channel;

/** The smallest mail server that accepts a message and keeps it. */
const mailServer = () =>
  net.createServer((socket) => {
    let data = null;
    let rest = "";
    const mail = {};
    socket.write("220 test ESMTP\r\n");
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      const lines = (rest + chunk.toString("utf8")).split("\r\n");
      rest = lines.pop();
      for (const line of lines) {
        if (data) {
          if (line !== ".") data.push(line);
          else {
            mails.push({ ...mail, raw: data.join("\n") });
            data = null;
            socket.write("250 queued\r\n");
          }
        } else if (/^(EHLO|HELO)/i.test(line)) socket.write("250 test\r\n");
        else if (/^MAIL FROM:/i.test(line)) {
          mail.from = line.match(/<(.*?)>/)[1];
          socket.write("250 ok\r\n");
        } else if (/^RCPT TO:/i.test(line)) {
          mail.to = line.match(/<(.*?)>/)[1];
          socket.write(refuse ?? "250 ok\r\n");
        } else if (/^DATA/i.test(line)) {
          data = [];
          socket.write("354 go ahead\r\n");
        } else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });

beforeAll(async () => {
  server = mailServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String(server.address().port);
  process.env.EMAIL_FROM = "School Office <office@school.test>";
  for (const key of ["SMTP_USER", "SMTP_PASSWORD", "SMTP_SECURE", "EMAIL_REDIRECT_TO"]) process.env[key] = "";
  channel = (await import("../src/messaging/channels/email.js")).default;
});

beforeEach(() => {
  mails = [];
  refuse = null;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

const message = {
  to: "parent@example.com",
  toName: 'Hassan "Ali"',
  subject: "فیس کی یاد دہانی",
  body: "محترم والدین\nFee: 4,500",
};
const decode = (raw) => {
  const body = raw.slice(raw.indexOf("\n\n") + 2);
  const text = /base64/i.test(raw) ? Buffer.from(body, "base64").toString("utf8") : body;
  return text.replace(/\r\n/g, "\n"); // mail lines end with CRLF
};

describe("Email channel", () => {
  it("delivers an Urdu message unchanged, from the school to the parent", async () => {
    const result = await channel.send(message);
    expect(result).toMatchObject({ status: "sent", provider: "smtp", deliveredTo: "parent@example.com" });
    expect(result.providerMessageId).toBeTruthy();
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ from: "office@school.test", to: "parent@example.com" });
    expect(decode(mails[0].raw)).toContain("محترم والدین\nFee: 4,500");
    expect(mails[0].raw).toMatch(/^Subject: =\?UTF-8\?/m);
  });

  it("can't be tricked into adding recipients or headers", async () => {
    await channel.send({ ...message, toName: "A\r\nBcc: thief@example.com", subject: "Hi\r\nBcc: thief@example.com" });
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe("parent@example.com");
    expect(mails[0].raw.split("\n\n")[0]).not.toMatch(/^Bcc:/im);
  });

  it("tries again after a temporary refusal, but not after a permanent one", async () => {
    refuse = "451 try later\r\n";
    await expect(channel.send(message)).rejects.toMatchObject({ retryable: true });
    refuse = "550 no such mailbox\r\n";
    await expect(channel.send(message)).rejects.toMatchObject({ retryable: false });
    expect(mails).toHaveLength(0);
  });
});
