// A short success / warning / error line. role="status" so screen readers announce changes.
export default function Message({ message }) {
  return (
    <p className={message ? `message ${message.type}` : "message"} role="status">
      {message?.text ?? ""}
    </p>
  );
}
