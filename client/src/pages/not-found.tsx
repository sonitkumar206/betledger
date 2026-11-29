// 404 page — shown for any hash route other than "/".
import { Card, CardContent } from "@/components/ui/card"; // card shell
import { AlertCircle } from "lucide-react"; // warning icon

export default function NotFound() {
  return (
    // Full-screen centred container on a light grey backdrop.
    <div className="min-h-screen w-full flex items-center justify-center bg-gray-50">
      <Card className="w-full max-w-md mx-4">
        <CardContent className="pt-6">
          {/* Header: warning icon + title. */}
          <div className="flex mb-4 gap-2">
            <AlertCircle className="h-8 w-8 text-red-500" />
            <h1 className="text-2xl font-bold text-gray-900">404 Page Not Found</h1>
          </div>

          {/* Helper text nudging back to a valid route. */}
          <p className="mt-4 text-sm text-gray-600">
            Did you forget to add the page to the router?
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
