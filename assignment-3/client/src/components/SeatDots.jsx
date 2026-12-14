export default function SeatDots({ capacity, memberCount, seatsLeft }) {
  const label = seatsLeft === 0 ? "No seats left" : `${seatsLeft} of ${capacity} seats left`;
  return (
    <div className="seats">
      <span className="dots" aria-hidden="true">
        {Array.from({ length: capacity }, (_, index) => (
          <span key={index} className={index < memberCount ? "dot taken" : "dot"} />
        ))}
      </span>
      <span className="seat-text">{label}</span>
    </div>
  );
}
