import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "晚会抽奖页面",
};

export default function LotteryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
