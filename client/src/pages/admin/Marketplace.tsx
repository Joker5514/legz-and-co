import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import AdminLayout from "@/components/AdminLayout";
import { Plus, Download, TrendingUp, Package } from "lucide-react";
import { toast } from "sonner";

export default function AdminMarketplace() {
  const [activeTab, setActiveTab] = useState("products");
  const [importSource, setImportSource] = useState("amazon");
  const [productUrl, setProductUrl] = useState("");
  const [margin, setMargin] = useState(30);

  const mockImportedProducts = [
    { id: 1, name: "Imported T-Shirt from Amazon", source: "amazon", costPrice: 8.99, sellingPrice: 24.99, margin: 64, quantity: 50, importedAt: "2024-04-10" },
    { id: 2, name: "Imported Hoodie from Walmart", source: "walmart", costPrice: 18.99, sellingPrice: 49.99, margin: 62, quantity: 30, importedAt: "2024-04-09" },
    { id: 3, name: "Vintage Cap from Etsy", source: "etsy", costPrice: 5.99, sellingPrice: 19.99, margin: 70, quantity: 75, importedAt: "2024-04-08" },
  ];

  const mockFulfillmentOrders = [
    { id: 1, productName: "Imported T-Shirt from Amazon", quantity: 25, status: "processing", address: "123 Main St, NY", createdAt: "2024-04-10", tracking: "TRK123456" },
    { id: 2, productName: "Imported Hoodie from Walmart", quantity: 15, status: "pending", address: "456 Oak Ave, LA", createdAt: "2024-04-09", tracking: null },
    { id: 3, productName: "Vintage Cap from Etsy", quantity: 40, status: "shipped", address: "789 Pine Rd, TX", createdAt: "2024-04-07", tracking: "TRK789012" },
  ];

  const handleImportProduct = () => {
    if (!productUrl) {
      toast.error("Please enter a product URL");
      return;
    }
    toast.success(`Product imported from ${importSource}!`);
    setProductUrl("");
  };

  const getSourceColor = (source: string) => {
    const colors: Record<string, string> = {
      amazon: "bg-orange-100 text-orange-800",
      walmart: "bg-blue-100 text-blue-800",
      etsy: "bg-red-100 text-red-800",
    };
    return colors[source] || "bg-white/10 text-neutral-300";
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: "bg-amber-500/15 text-amber-300",
      processing: "bg-blue-100 text-blue-800",
      shipped: "bg-green-100 text-green-800",
      delivered: "bg-green-100 text-green-800",
    };
    return colors[status] || "bg-white/10 text-neutral-300";
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-3xl font-bold mb-2">Marketplace</h1>
          <p className="text-muted-foreground">Manage sourced products and fulfillment</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">3</div>
              <p className="text-xs text-muted-foreground">Imported Products</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">155</div>
              <p className="text-xs text-muted-foreground">Total Stock</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">65%</div>
              <p className="text-xs text-muted-foreground">Avg Margin</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-2xl font-bold">$2,450</div>
              <p className="text-xs text-muted-foreground">Est. Revenue</p>
            </CardContent>
          </Card>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b">
          <button
            onClick={() => setActiveTab("products")}
            className={`px-4 py-2 font-medium border-b-2 transition-colors ${
              activeTab === "products"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Package className="w-4 h-4 inline mr-2" />
            Imported Products
          </button>
          <button
            onClick={() => setActiveTab("fulfillment")}
            className={`px-4 py-2 font-medium border-b-2 transition-colors ${
              activeTab === "fulfillment"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <TrendingUp className="w-4 h-4 inline mr-2" />
            Fulfillment Orders
          </button>
          <button
            onClick={() => setActiveTab("import")}
            className={`px-4 py-2 font-medium border-b-2 transition-colors ${
              activeTab === "import"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Plus className="w-4 h-4 inline mr-2" />
            Import Product
          </button>
        </div>

        {/* Import Product Tab */}
        {activeTab === "import" && (
          <Card>
            <CardHeader>
              <CardTitle>Import Product</CardTitle>
              <CardDescription>Add products from Amazon, Walmart, or Etsy</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">Source</label>
                <select
                  value={importSource}
                  onChange={(e) => setImportSource(e.target.value)}
                  className="w-full border rounded-lg px-3 py-2"
                >
                  <option value="amazon">Amazon</option>
                  <option value="walmart">Walmart</option>
                  <option value="etsy">Etsy</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Product URL</label>
                <Input
                  placeholder="https://www.amazon.com/product..."
                  value={productUrl}
                  onChange={(e) => setProductUrl(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Profit Margin (%)</label>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  value={margin}
                  onChange={(e) => setMargin(parseInt(e.target.value))}
                />
              </div>

              <Button onClick={handleImportProduct} className="w-full">
                <Plus className="w-4 h-4 mr-2" />
                Import Product
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Imported Products Tab */}
        {activeTab === "products" && (
          <div className="space-y-4">
            {mockImportedProducts.map((product) => (
              <Card key={product.id}>
                <CardContent className="pt-6">
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <h3 className="font-semibold">{product.name}</h3>
                        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${getSourceColor(product.source)}`}>
                          {product.source.toUpperCase()}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-4 text-sm">
                        <div>
                          <p className="text-muted-foreground">Cost Price</p>
                          <p className="font-semibold">${product.costPrice}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Selling Price</p>
                          <p className="font-semibold">${product.sellingPrice}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Margin</p>
                          <p className="font-semibold text-green-600">{product.margin}%</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Stock</p>
                          <p className="font-semibold">{product.quantity} units</p>
                        </div>
                      </div>
                    </div>
                    <Button variant="outline" size="sm">
                      Manage
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Fulfillment Orders Tab */}
        {activeTab === "fulfillment" && (
          <div className="space-y-4">
            {mockFulfillmentOrders.map((order) => (
              <Card key={order.id}>
                <CardContent className="pt-6">
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <h3 className="font-semibold">{order.productName}</h3>
                        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${getStatusColor(order.status)}`}>
                          {order.status.toUpperCase()}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-4 text-sm">
                        <div>
                          <p className="text-muted-foreground">Quantity</p>
                          <p className="font-semibold">{order.quantity} units</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Address</p>
                          <p className="font-semibold text-xs">{order.address}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Created</p>
                          <p className="font-semibold">{order.createdAt}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">Tracking</p>
                          <p className="font-semibold">{order.tracking || "N/A"}</p>
                        </div>
                      </div>
                    </div>
                    <Button variant="outline" size="sm">
                      Update Status
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
