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
          Open the Payload admin interface to manage bicycles, contact submissions, and blog posts.
        </p>
        <Link href="/admin">Go to admin</Link>
      </div>
    </main>
  )
}