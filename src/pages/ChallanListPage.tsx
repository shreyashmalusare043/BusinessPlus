import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getChallanItemsForChallans, getMyChallans, deleteChallan, checkSubscriptionStatus } from '@/db/api';
import { Skeleton } from '@/components/ui/skeleton';
import { Plus, Eye, Pencil, Trash2, Lock, Crown, FileText, X } from 'lucide-react';
import { toast } from 'sonner';
import type { DeliveryChallan, DeliveryChallanItem } from '@/types';
import DocumentSearchInput from '@/components/common/DocumentSearchInput';

const purposeLabels: Record<string, string> = {
  job_work: 'Job Work',
  return_after_job_work: 'Return after Job Work',
  repair: 'For Repair',
  sample: 'For Sample',
  branch_transfer: 'Branch Transfer',
  sales: 'For Sales',
};

export default function ChallanListPage() {
  const [challans, setChallans] = useState<DeliveryChallan[]>([]);
  const [challanItems, setChallanItems] = useState<DeliveryChallanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasPremium, setHasPremium] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedParty, setSelectedParty] = useState('all');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');
  const [selectedPurpose, setSelectedPurpose] = useState('all');
  const navigate = useNavigate();

  useEffect(() => {
    loadChallans();
    checkPremium();
  }, []);

  const checkPremium = async () => {
    try {
      const premium = await checkSubscriptionStatus();
      setHasPremium(premium);
    } catch (error) {
      console.error('Failed to check subscription:', error);
    }
  };

  const loadChallans = async () => {
    try {
      const data = await getMyChallans();
      setChallans(data);
      setChallanItems(await getChallanItemsForChallans(data.map((challan) => challan.id)));
    } catch (error) {
      console.error('Failed to load delivery challans:', error);
      toast.error('Failed to load delivery challans and their items');
    } finally {
      setLoading(false);
    }
  };

  const itemsByChallanId = useMemo(() => {
    const itemsById = new Map<string, DeliveryChallanItem[]>();
    challanItems.forEach((item) => {
      const items = itemsById.get(item.challan_id) || [];
      items.push(item);
      itemsById.set(item.challan_id, items);
    });
    return itemsById;
  }, [challanItems]);

  const searchSuggestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];

    return challans.flatMap((challan) => (itemsByChallanId.get(challan.id) || [])
      .filter((item) =>
        [item.item_name, item.description, item.hsn_code, item.quantity, item.unit]
          .some((value) => String(value ?? '').toLowerCase().includes(query)),
      )
      .map((item) => ({
        id: item.id,
        title: item.item_name,
        detail: `Qty ${item.quantity} ${item.unit} · ${challan.challan_no}`,
        documentNumber: challan.challan_no,
      })))
      .slice(0, 8);
  }, [challans, itemsByChallanId, searchQuery]);

  const parties = useMemo(
    () => Array.from(new Set(challans.map((challan) => challan.party_name).filter(Boolean)))
      .sort((left, right) => left.localeCompare(right)),
    [challans],
  );

  const filteredChallans = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return challans.filter((challan) => {
      const challanDate = String(challan.challan_date || '').slice(0, 10);
      const matchesSearch = !query ||
        [
          challan.challan_no,
          challan.company_challan_no,
          challan.challan_date,
          challan.party_name,
          challan.place_of_supply,
          purposeLabels[challan.purpose],
        ].some((value) => String(value ?? '').toLowerCase().includes(query)) ||
        (itemsByChallanId.get(challan.id) || []).some((item) =>
          [item.item_name, item.description, item.hsn_code, item.quantity, item.unit]
            .some((value) => String(value ?? '').toLowerCase().includes(query)),
        );

      return matchesSearch &&
        (selectedParty === 'all' || challan.party_name === selectedParty) &&
        (!filterFromDate || challanDate >= filterFromDate) &&
        (!filterToDate || challanDate <= filterToDate) &&
        (selectedPurpose === 'all' || challan.purpose === selectedPurpose);
    });
  }, [challans, filterFromDate, filterToDate, itemsByChallanId, searchQuery, selectedParty, selectedPurpose]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedParty !== 'all' || filterFromDate || filterToDate || selectedPurpose !== 'all',
  );

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedParty('all');
    setFilterFromDate('');
    setFilterToDate('');
    setSelectedPurpose('all');
  };

  const handleCreateClick = () => {
    if (!hasPremium) {
      toast.error('Delivery Challan is a premium feature. Please contact us to request access.');
      navigate('/help', {
        state: {
          subject: 'Premium access request',
          message: 'I would like to request premium access for Delivery Challan. Please contact me with the next steps.',
        },
      });
      return;
    }
    navigate('/delivery-challans/create');
  };

  const handleDelete = async (challanId: string) => {
    if (!confirm('Are you sure you want to delete this delivery challan?')) return;

    try {
      await deleteChallan(challanId);
      toast.success('Delivery challan deleted successfully');
      loadChallans();
    } catch (error: any) {
      toast.error(error.message || 'Failed to delete delivery challan');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-9 w-64 max-w-full bg-muted" />
          <Skeleton className="h-10 w-full sm:w-48 bg-muted" />
        </div>
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-48 bg-muted" />
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-12 w-full bg-muted" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!hasPremium && (
        <Alert className="border-orange-500 bg-orange-50 dark:bg-orange-950">
          <Crown className="h-4 w-4 text-orange-600" />
          <AlertTitle className="text-orange-900 dark:text-orange-100">Premium Feature</AlertTitle>
          <AlertDescription className="text-orange-800 dark:text-orange-200">
            Delivery Challan is available only for paid subscribers. 
            <Button 
              variant="link" 
              className="p-0 h-auto ml-1 text-orange-600 hover:text-orange-700"
              onClick={() =>
                navigate('/help', {
                  state: {
                    subject: 'Premium access request',
                    message: 'I would like to request premium access for Delivery Challan. Please contact me with the next steps.',
                  },
                })
              }
            >
              Upgrade now
            </Button> to unlock this feature.
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold sm:text-3xl">Delivery Challans</h1>
        <Button onClick={handleCreateClick} disabled={!hasPremium} className="min-h-11 w-full justify-center sm:w-auto">
          {!hasPremium && <Lock className="mr-2 h-4 w-4" />}
          {hasPremium && <Plus className="mr-2 h-4 w-4" />}
          Create Delivery Challan
        </Button>
      </div>

      <Card className="border-border/70 shadow-sm">
        <CardHeader className="space-y-1 px-4 pb-3 pt-5 sm:px-6">
          <CardTitle className="text-lg tracking-tight">Find a delivery challan</CardTitle>
          <CardDescription>Search by challan, party, product, or HSN. Narrow results by party, date, and purpose.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-4 pb-5 sm:px-6 sm:pb-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <div className="min-w-0">
              <DocumentSearchInput
                id="challan-search"
                label="Search challans"
                placeholder="Challan, party, product, qty..."
                value={searchQuery}
                suggestions={searchSuggestions}
                onChange={setSearchQuery}
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="challan-party-filter" className="text-xs sm:text-sm">Filter by Party</Label>
              <Select value={selectedParty} onValueChange={setSelectedParty}>
                <SelectTrigger id="challan-party-filter" className="text-sm">
                  <SelectValue placeholder="All Parties" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Parties</SelectItem>
                  {parties.map((party) => (
                    <SelectItem key={party} value={party}>{party}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="challan-from-date" className="text-xs sm:text-sm">From Date</Label>
              <Input
                id="challan-from-date"
                type="date"
                value={filterFromDate}
                max={filterToDate || undefined}
                onChange={(event) => setFilterFromDate(event.target.value)}
                className="text-sm"
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="challan-to-date" className="text-xs sm:text-sm">To Date</Label>
              <Input
                id="challan-to-date"
                type="date"
                value={filterToDate}
                min={filterFromDate || undefined}
                onChange={(event) => setFilterToDate(event.target.value)}
                className="text-sm"
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="challan-purpose-filter" className="text-xs sm:text-sm">Purpose</Label>
              <Select value={selectedPurpose} onValueChange={setSelectedPurpose}>
                <SelectTrigger id="challan-purpose-filter" className="text-sm">
                  <SelectValue placeholder="All Purposes" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Purposes</SelectItem>
                  {Object.entries(purposeLabels).map(([purpose, label]) => (
                    <SelectItem key={purpose} value={purpose}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {hasActiveFilters && (
            <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Showing {filteredChallans.length} of {challans.length} delivery challans
              </p>
              <Button variant="outline" size="sm" onClick={clearFilters} className="w-full sm:w-auto">
                <X className="mr-2 h-4 w-4" />
                Clear filters
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b px-4 py-4 sm:px-6">
          <CardTitle className="text-lg">Delivery challan register</CardTitle>
          <CardDescription>
            Showing {filteredChallans.length} {filteredChallans.length === 1 ? 'challan' : 'challans'}
            {hasActiveFilters ? ` · ${challans.length} total` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5">
          {filteredChallans.length === 0 ? (
            <div className="rounded-xl border border-dashed py-12 text-center">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <FileText className="h-6 w-6 text-muted-foreground" />
              </span>
              <p className="mb-1 text-sm font-semibold">
                {challans.length === 0 ? 'No delivery challans created yet' : 'No delivery challans match your filters'}
              </p>
              <p className="mb-4 text-sm text-muted-foreground">
                {challans.length === 0 ? 'Create your first delivery challan to get started.' : 'Try adjusting your search or filters.'}
              </p>
              {challans.length === 0 ? (
                <Button onClick={handleCreateClick} disabled={!hasPremium} className="min-h-10 w-full sm:w-auto">
                  {!hasPremium && <Lock className="mr-2 h-4 w-4" />}
                  {hasPremium && <Plus className="mr-2 h-4 w-4" />}
                  Create your first challan
                </Button>
              ) : (
                <Button onClick={clearFilters} variant="outline">Clear filters</Button>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {filteredChallans.map((challan) => (
                  <article key={challan.id} className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <button
                          type="button"
                          className="break-words text-left font-semibold text-primary hover:underline"
                          onClick={() => navigate(`/delivery-challans/${challan.id}`)}
                        >
                          {challan.challan_no}
                        </button>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {new Date(challan.challan_date).toLocaleDateString('en-IN')}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                        {purposeLabels[challan.purpose]}
                      </span>
                    </div>
                    <div className="space-y-2 border-t pt-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-[11px] font-bold text-teal-800 dark:bg-teal-950 dark:text-teal-200">
                          {challan.party_name.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="min-w-0 break-words text-sm font-medium">{challan.party_name}</span>
                      </div>
                      <p className="break-words pl-10 text-xs text-muted-foreground">
                        Place of supply: {challan.place_of_supply}
                      </p>
                    </div>
                    <div className="flex gap-2 border-t pt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-10 min-w-0 flex-1 px-2"
                        aria-label={`View challan ${challan.challan_no}`}
                        onClick={() => navigate(`/delivery-challans/${challan.id}`)}
                      >
                        <Eye className="mr-1 h-4 w-4 shrink-0" />
                        View
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-10 min-w-0 flex-1 px-2"
                        aria-label={`Edit challan ${challan.challan_no}`}
                        onClick={() => navigate(`/delivery-challans/${challan.id}/edit`)}
                      >
                        <Pencil className="mr-1 h-4 w-4 shrink-0" />
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-10 min-w-0 flex-1 px-2 text-destructive hover:text-destructive"
                        aria-label={`Delete challan ${challan.challan_no}`}
                        onClick={() => handleDelete(challan.id)}
                      >
                        <Trash2 className="mr-1 h-4 w-4 shrink-0" />
                        Delete
                      </Button>
                    </div>
                  </article>
                ))}
              </div>

              <div className="hidden overflow-x-auto rounded-lg border md:block">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="whitespace-nowrap">Challan No.</TableHead>
                    <TableHead className="whitespace-nowrap">Date</TableHead>
                    <TableHead className="whitespace-nowrap">Party</TableHead>
                    <TableHead className="whitespace-nowrap">Place of Supply</TableHead>
                    <TableHead className="whitespace-nowrap">Purpose</TableHead>
                    <TableHead className="whitespace-nowrap text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredChallans.map((challan) => (
                    <TableRow key={challan.id} className="transition-colors hover:bg-muted/30">
                      <TableCell className="whitespace-nowrap">
                        <button
                          type="button"
                          className="font-semibold text-primary hover:underline"
                          onClick={() => navigate(`/delivery-challans/${challan.id}`)}
                        >
                          {challan.challan_no}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {new Date(challan.challan_date).toLocaleDateString('en-IN')}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2.5 whitespace-nowrap">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-100 text-[11px] font-bold text-teal-800 dark:bg-teal-950 dark:text-teal-200">
                            {challan.party_name.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="font-medium">{challan.party_name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{challan.place_of_supply}</TableCell>
                      <TableCell className="whitespace-nowrap">{purposeLabels[challan.purpose]}</TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9 rounded-lg px-2.5 text-xs"
                            aria-label={`View challan ${challan.challan_no}`}
                            onClick={() => navigate(`/delivery-challans/${challan.id}`)}
                          >
                            <Eye className="mr-1.5 h-4 w-4" />
                            View
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9 rounded-lg px-2.5 text-xs"
                            aria-label={`Edit challan ${challan.challan_no}`}
                            onClick={() => navigate(`/delivery-challans/${challan.id}/edit`)}
                          >
                            <Pencil className="mr-1.5 h-4 w-4" />
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9 rounded-lg px-2.5 text-xs text-destructive hover:text-destructive"
                            aria-label={`Delete challan ${challan.challan_no}`}
                            onClick={() => handleDelete(challan.id)}
                          >
                            <Trash2 className="mr-1.5 h-4 w-4" />
                            Delete
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
