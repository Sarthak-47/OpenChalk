"use client";

import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { newId } from "@/lib/code/open";

export function NewProgram() {
  const router = useRouter();
  return (
    <>
      <button className="primary" onClick={() => router.push(`/code/${newId()}`)}><Icon name="plus" /> New program</button>
      <button onClick={() => router.push(`/code/${newId("sql-")}`)}><Icon name="plus" /> New SQL script</button>
    </>
  );
}
