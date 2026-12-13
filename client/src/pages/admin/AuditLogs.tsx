import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import AdminLayout from "@/components/AdminLayout";
import { Search, Filter, Download } from "lucide-react";

export default function AdminAuditLogs() {
  const [searchTerm, setSearchTerm] = useState("");
  const [filterAction, setFilterAction] = useState("all");

  // Mock audit logs
  const mockLogs = [
    { id: 1, timestamp: "2024-04-11 14:30:22", user: "admin@legzandco.example", action: "order_updated", target: "Order #1005", details: "Status changed from pending to processing", status: "success" },
    { id: 2, timestamp: "2024-04-11 14:25:15", user: "admin@legzandco.example", action: "product_created", target: "Product: Classic Tee", details: "New product added to catalog", status: "success" },
    { id: 3, timestamp: "2024-04-11 14:20:08", user: "manager@legzandco.example", action: "customer_updated", target: "Customer #42", details: "Email updated", status: "success" },
    { id: 4, timestamp: "2024-04-11 14:15:45", user: "admin@legzandco.example", action: "order_cancelled", target: "Order #1004", details: "Customer requested cancellation", status: "success" },
    { id: 5, timestamp: "2024-04-11 14:10:32", user: "manager@legzandco.example", action: "payment_processed", target: "Order #1003", details: "Payment of $149.99 processed", status: "success" },
    { id: 6, timestamp: "2024-04-11 14:05:18", user: "admin@legzandco.example", action: "inventory_updated", target: "Product #15", details: "Stock reduced by 5 units", status: "success" },
    { id: 7, timestamp: "2024-04-11 13:55:42", user: "admin@legzandco.example", action: "user_login", target: "admin@legzandco.example", details: "Admin logged in", status: "success" },
    { id: 8, timestamp: "2024-04-11 13:45:20", user: "manager@legzandco.example", action: "report_generated", target: "Weekly Sales Report", details: "Report generated and exported", status: "success" },
  ];

  const filteredLogs = mockLogs.filter(log => {
    const matchesSearch = 
      log.user.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.target.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesAction = filterAction === "all" || log.action === filterAction;
    return matchesSearch && matchesAction;
  });

  const actionCounts = {
    all: mockLogs.length,
    order_updated: mockLogs.filter(l => l.action === "order_updated").length,
    product_created: mockLogs.filter(l => l.action === "product_created").length,
    payment_processed: mockLogs.filter(l => l.action === "payment_processed").length,
  };

  const getActionColor = (action: string) => {
    const colors: Record<string, string> = {
      order_updated: "bg-blue-100 text-blue-800",
      product_created: "bg-green-100 text-green-800",
      customer_updated: "bg-purple-500/15 text-purple-300",
      order_cancelled: "bg-red-100 text-red-800",
      payment_processed: "bg-green-100 text-green-800",
      inventory_updated: "bg-amber-500/15 text-amber-300",
      user_login: "bg-white/10 text-neutral-300",
      report_generated: "bg-indigo-100 text-indigo-800",
    };
    return colors[action] || "bg-white/10 text-neutral-300";
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-3xl font-bold mb-2">Audit Logs</h1>
          <p className="text-muted-foreground">Track all system activities and changes</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">{actionCounts.all}</div>
              <p className="text-xs text-muted-foreground">Total Events</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">{actionCounts.order_updated}</div>
              <p className="text-xs text-muted-foreground">Order Updates</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">{actionCounts.payment_processed}</div>
              <p className="text-xs text-muted-foreground">Payments</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">100%</div>
              <p className="text-xs text-muted-foreground">Success Rate</p>
            </CardContent>
          </Card>
        </div>

        {/* Search and Filter */}
        <Card>
          <CardHeader>
            <CardTitle>Search & Filter</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-4 flex-col md:flex-row">
              <div className="flex-1">
                <Input
                  placeholder="Search by user, action, or target..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>

              <div className="flex-1">
                <select
                  value={filterAction}
                  onChange={(e) => setFilterAction(e.target.value)}
                  className="w-full border rounded-md px-3 py-2 bg-background"
                >
                  <option value="all">All Actions</option>
                  <option value="order_updated">Order Updated</option>
                  <option value="product_created">Product Created</option>
                  <option value="payment_processed">Payment Processed</option>
                </select>
              </div>

              <Button variant="outline">
                <Download className="w-4 h-4 mr-2" />
                Export
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Audit Logs Table */}
        <Card>
          <CardHeader>
            <CardTitle>Activity Log ({filteredLogs.length})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {filteredLogs.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">No logs found</p>
              ) : (
                filteredLogs.map((log) => (
                  <div key={log.id} className="flex items-start gap-4 p-4 border rounded-lg hover:bg-muted/50 transition-all">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${getActionColor(log.action)}`}>
                          {log.action.replace(/_/g, " ").toUpperCase()}
                        </span>
                        <span className="text-xs text-muted-foreground">{log.timestamp}</span>
                      </div>
                      <p className="font-semibold">{log.target}</p>
                      <p className="text-sm text-muted-foreground">{log.details}</p>
                      <p className="text-xs text-muted-foreground mt-2">By: {log.user}</p>
                    </div>
                    <div className="text-right">
                      <span className="px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                        {log.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminLayout>
  );
}
