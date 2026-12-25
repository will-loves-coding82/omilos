import { Suspense } from "react";
import { HomeServer } from "./components/home-server";

export default async function HomePage() {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <HomeServer />
    </Suspense>
  )
}
