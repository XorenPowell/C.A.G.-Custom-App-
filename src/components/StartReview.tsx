"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { markJobBeingReviewed } from "@/app/actions/job-status";

/** Renders nothing. When a dispatcher opens a new request, it moves to Being reviewed. */
export default function StartReview({ jobId }: { jobId: string }) {
  const router = useRouter();
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    markJobBeingReviewed(jobId).then((result) => {
      if (!result.error) router.refresh();
    });
  }, [jobId, router]);

  return null;
}
