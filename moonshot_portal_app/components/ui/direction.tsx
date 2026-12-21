"use client";

import * as React from "react";

type Direction = "ltr" | "rtl";

function DirectionProvider({
  children,
}: {
  dir?: Direction;
  direction?: Direction;
  children: React.ReactNode;
}) {
  return children;
}

function useDirection(): Direction | undefined {
  return undefined;
}

export { DirectionProvider, useDirection };
