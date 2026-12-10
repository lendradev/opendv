import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      <p className="text-muted-foreground text-sm">404</p>
      <h1 className="text-2xl font-semibold">This page does not exist</h1>
      <p className="text-muted-foreground max-w-prose">
        The address you asked for is not part of this application.
      </p>
      <Link href="/" className="text-sm underline underline-offset-4">
        Back to the start
      </Link>
    </main>
  );
}
