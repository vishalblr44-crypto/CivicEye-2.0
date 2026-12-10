const CIVIC_VIDEO_URL = 'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260506_081238_406ed0e3-5d83-436e-a512-0bbff7ec5b95.mp4';

export default function GlobalVideoBackground() {
  return (
    <video
      className="global-video-background"
      autoPlay
      muted
      loop
      playsInline
      aria-hidden="true"
      tabIndex={-1}
    >
      <source src={CIVIC_VIDEO_URL} type="video/mp4" />
    </video>
  );
}
