export default function BrandWordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`hoez-wordmark ${className}`}>
      <span className="hoez-wordmark-name">HOEZ</span>
      <span className="hoez-wordmark-online">.online</span>
    </span>
  );
}
