import Link from 'next/link'

export default function HomePage() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        fontFamily: 'system-ui, sans-serif',
        padding: '2rem',
      }}
    >
      <div style={{ maxWidth: 640 }}>
        <h1 style={{ fontSize: '2rem', marginBottom: '1rem' }}>Etika Bikes CMS</h1>
        <p style={{ marginBottom: '1rem' }}>
          Explore tours and request a booking, or open Payload to manage the CMS.
        </p>
        <p style={{ marginBottom: '1rem' }}>
          <Link href="/booking">Book a tour</Link>
        </p>
        <Link href="/admin">Go to admin</Link>
      </div>
    </main>
  )
}