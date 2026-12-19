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
          Manage the website content and booking records in Payload.
        </p>
        <Link href="/admin/login">Go to admin</Link>
      </div>
    </main>
  )
}