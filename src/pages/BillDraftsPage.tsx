import { useEffect, useState } from 'react';
import { ArrowLeft, FileText, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';
import { deleteBillDraft, getBillDrafts, type BillDraft } from '@/lib/billDrafts';

export default function BillDraftsPage() {
  const { user } = useAuth();
  const [drafts, setDrafts] = useState<BillDraft[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    if (!user?.id) return;
    try {
      setDrafts(getBillDrafts(user.id));
    } catch (error) {
      console.error('Failed to load bill drafts:', error);
      toast.error('Could not load saved bill drafts');
    }
  }, [user?.id]);

  const handleDelete = (draftId: string) => {
    if (!user?.id) return;
    try {
      deleteBillDraft(user.id, draftId);
      setDrafts((current) => current.filter((draft) => draft.id !== draftId));
      toast.success('Draft deleted');
    } catch (error) {
      console.error('Failed to delete bill draft:', error);
      toast.error('Could not delete the bill draft');
    }
  };

  return (
    <div className="space-y-6 px-4 md:px-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Bill Drafts</h1>
          <p className="text-sm text-muted-foreground">Continue creating an unfinished bill.</p>
        </div>
        <Button variant="outline" onClick={() => navigate('/bills')}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to Bills
        </Button>
      </div>

      {drafts.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <FileText className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">No saved bill drafts.</p>
            <Button onClick={() => navigate('/bills/create')}>Create Bill</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {drafts.map((draft) => (
            <Card key={draft.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                <div className="min-w-0">
                  <CardTitle className="truncate text-lg">
                    {draft.data.customer_name.trim() || 'Untitled bill'}
                  </CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {draft.data.items.filter((item) => item.item_name.trim()).length} item(s)
                    {' · '}Last saved {new Date(draft.updatedAt).toLocaleString('en-IN')}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Delete draft"
                  onClick={() => handleDelete(draft.id)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </CardHeader>
              <CardContent className="pt-0">
                <Button onClick={() => navigate(`/bills/drafts/${draft.id}`)}>Continue Draft</Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
