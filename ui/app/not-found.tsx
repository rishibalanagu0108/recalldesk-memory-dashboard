import Link from "next/link";
import { Button } from "@/components/ui/button";

interface NotFoundProps {
  statusCode?: number;
  message?: string;
  title?: string;
}

const getStatusCode = (message: string) => {
  const possibleStatusCodes = ["404", "403", "500", "422"];
  const potentialStatusCode = possibleStatusCodes.find((code) =>
    message.includes(code),
  );
  return potentialStatusCode ? parseInt(potentialStatusCode) : undefined;
};

export default function NotFound({
  statusCode,
  message = "Page Not Found",
  title,
}: NotFoundProps) {
  const potentialStatusCode = getStatusCode(message);

  return (
    <div className="grid place-items-center py-24 px-6 text-center">
      <p className="text-sm font-medium text-muted-foreground">
        {statusCode ?? potentialStatusCode ?? 404}
      </p>
      <h1 className="my-4 text-base font-semibold">{title || message}</h1>
      <Button asChild variant="outline">
        <Link href="/">Go home</Link>
      </Button>
    </div>
  );
}
