'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Loader2 } from 'lucide-react';

interface DummyParticipantGeneratorProps {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  onGenerate: (count: number) => void;
}

export function DummyParticipantGenerator({ isOpen, setIsOpen, onGenerate }: DummyParticipantGeneratorProps) {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [count, setCount] = useState<number>(10);

  const handleGenerate = () => {
    if (count <= 0 || count > 500) {
        toast({
            variant: 'destructive',
            title: 'Invalid Number',
            description: 'Please enter a number between 1 and 500.',
        });
        return;
    }
    
    setIsLoading(true);
    
    // Simulate network delay for a better user experience
    setTimeout(() => {
        onGenerate(count);
        toast({
            title: 'Success',
            description: `${count} dummy participants generated.`,
        });
        setIsLoading(false);
        setIsOpen(false);
    }, 500);

  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-headline">Generate Dummy Participants</DialogTitle>
          <DialogDescription>
            Enter the number of dummy participants you want to create.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="participant-count">Number of Participants</Label>
              <Input
                id="participant-count"
                type="number"
                value={count}
                onChange={(e) => setCount(parseInt(e.target.value, 10))}
                placeholder="e.g., 50"
                min="1"
                max="500"
                disabled={isLoading}
              />
            </div>
        </div>
        <DialogFooter className="pt-4">
          <Button type="button" variant="outline" onClick={() => setIsOpen(false)} disabled={isLoading}>Cancel</Button>
          <Button type="button" onClick={handleGenerate} disabled={isLoading}>
            {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Generate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
