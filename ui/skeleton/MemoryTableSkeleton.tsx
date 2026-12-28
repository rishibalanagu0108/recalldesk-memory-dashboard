import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { HiMiniRectangleStack } from "react-icons/hi2"
import { PiSwatches } from "react-icons/pi"
import { GoPackage } from "react-icons/go"
import { CiCalendar } from "react-icons/ci"
import { MoreHorizontal } from "lucide-react"

export function MemoryTableSkeleton() {
  // Create an array of 5 items for the loading state
  const loadingRows = Array(5).fill(null)

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow className="bg-slate-50 hover:bg-slate-50">
            <TableHead className="w-[50px] pl-4">
              <div className="h-4 w-4 rounded bg-slate-100/50 animate-pulse" />
            </TableHead>
            <TableHead className="border-border">
              <div className="flex items-center min-w-[600px]">
                <HiMiniRectangleStack className="mr-1" />
                Memory
              </div>
            </TableHead>
            <TableHead className="border-border">
              <div className="flex items-center">
                <PiSwatches className="mr-1" size={15} />
                Categories
              </div>
            </TableHead>
            <TableHead className="w-[140px] border-border">
              <div className="flex items-center">
                <GoPackage className="mr-1" />
                Source App
              </div>
            </TableHead>
            <TableHead className="w-[140px] border-border">
              <div className="flex items-center w-full justify-center">
                <CiCalendar className="mr-1" size={16} />
                Created On
              </div>
            </TableHead>
            <TableHead className="text-right border-border flex justify-center">
              <div className="flex items-center justify-end">
                <MoreHorizontal className="h-4 w-4 mr-2" />
              </div>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loadingRows.map((_, index) => (
            <TableRow key={index} className="animate-pulse">
              <TableCell className="pl-4">
                <div className="h-4 w-4 rounded bg-slate-50" />
              </TableCell>
              <TableCell>
                <div className="h-4 w-3/4 bg-slate-50 rounded" />
              </TableCell>
              <TableCell>
                <div className="flex gap-1">
                  <div className="h-5 w-16 bg-slate-50 rounded-full" />
                  <div className="h-5 w-16 bg-slate-50 rounded-full" />
                </div>
              </TableCell>
              <TableCell className="w-[140px]">
                <div className="h-6 w-24 mx-auto bg-slate-50 rounded" />
              </TableCell>
              <TableCell className="w-[140px]">
                <div className="h-4 w-20 mx-auto bg-slate-50 rounded" />
              </TableCell>
              <TableCell>
                <div className="h-8 w-8 bg-slate-50 rounded mx-auto" />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
} 