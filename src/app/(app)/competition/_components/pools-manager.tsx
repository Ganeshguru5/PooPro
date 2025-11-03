

'use client';

import { useState, useMemo } from 'react';
import { Shuffle, Users, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from '@/components/ui/dropdown-menu';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useToast } from '@/hooks/use-toast';
import type { Competition, Participant } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import { getCategoryInfo } from '@/lib/categories';


interface PoolsManagerProps {
  competition: Competition;
  participants: Participant[];
  setParticipants: React.Dispatch<React.SetStateAction<Participant[]>>;
}

export default function PoolsManager({ competition, participants, setParticipants }: PoolsManagerProps) {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  
  const pools = useMemo(() => {
    const grouped: { [key: string]: Participant[] } = {};
    participants.forEach(p => {
      const poolKey = p.pool_assignment || 'unassigned';
      if (!grouped[poolKey]) {
        grouped[poolKey] = [];
      }
      grouped[poolKey].push(p);
    });
    return Object.entries(grouped).sort(([keyA], [keyB]) => keyA.localeCompare(keyB));
  }, [participants]);

  const handleGeneratePools = () => {
    if (participants.length === 0) {
      toast({ variant: 'destructive', title: 'Error', description: 'No participants to assign to pools.' });
      return;
    }

    setIsLoading(true);

    try {
      // Simple 2-pool split
      const numPools = 2;
      const shuffledParticipants = [...participants].sort(() => 0.5 - Math.random());
      
      const updatedParticipants = shuffledParticipants.map((participant, index) => {
        const poolNumber = (index % numPools) + 1;
        return { ...participant, pool_assignment: `Pool ${poolNumber}` };
      });
      
      setParticipants(updatedParticipants);
      toast({ title: 'Success', description: 'Pools have been generated.' });

    } catch (error) {
      console.error(error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to generate pools.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleManualAssignment = (participantId: string, newPool: string) => {
    const participantToMove = participants.find(p => p.id === participantId);
    if (!participantToMove) return;

    // The logic to prevent same district in a pool is complex with manual assignment.
    // For now, we allow it but a better strategy might be needed for strict tournaments.
    // A simple warning could be implemented if needed.
    
    setParticipants(prev =>
      prev.map(p => (p.id === participantId ? { ...p, pool_assignment: newPool === 'unassigned' ? null : newPool } : p))
    );
  };
  
  const poolNames = useMemo(() => ['unassigned', ...pools.filter(([key]) => key !== 'unassigned').map(([key]) => key)], [pools]);
  
  const handleExportPDF = () => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const { ageCategoryName, weightCategoryName, weightCategoryDescription } = getCategoryInfo(competition.age_category, competition.weight_category);
    
    // --- PDF Header ---
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(competition.competition_name, pageWidth / 2, 15, { align: 'center' });
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    if (competition.start_date && !isNaN(new Date(competition.start_date).getTime())) {
        doc.text(`Date: ${format(new Date(competition.start_date), 'dd/MM/yyyy')}`, pageWidth / 2, 21, { align: 'center' });
    }
    doc.text(`Organized by: ${competition.organized_by}`, pageWidth / 2, 27, { align: 'center' });
    doc.text(competition.address, pageWidth / 2, 33, { align: 'center' });

    let yPos = 40;

    const sortedParticipants = [...participants].sort((a, b) => a.name.localeCompare(b.name));
    const midPoint = Math.ceil(sortedParticipants.length / 2);
    const pool1 = sortedParticipants.slice(0, midPoint);
    const pool2 = sortedParticipants.slice(midPoint);

    const twoPools = [
      { name: 'Pool 1', participants: pool1 },
      { name: 'Pool 2', participants: pool2 }
    ];

    const drawBracketForPool = (poolParticipants: Participant[], startY: number, poolName: string) => {
        if (poolParticipants.length === 0) return startY;
        
        // --- Bracket Configuration ---
        const playerBoxHeight = 6;
        const playerBoxWidth = 45;
        const verticalGap = 1.5;
        const horizontalGap = 12;
        const startX = 14;

        // --- Header for the Pool ---
        doc.setFontSize(12);
        doc.setFont('helvetica', 'bold');
        doc.text(poolName, pageWidth / 2, startY, { align: 'center' });
        let currentY = startY + 8;
        
        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        doc.text(`${ageCategoryName} - ${weightCategoryName}`, startX, currentY);

        if (weightCategoryDescription) {
            doc.setFontSize(7);
            doc.setFont('helvetica', 'normal');
            doc.text(`Weight: ${weightCategoryDescription}`, startX, currentY + 3);
        }
        currentY += 8;

        const numPlayers = poolParticipants.length;
        const nextPowerOfTwo = Math.pow(2, Math.ceil(Math.log2(numPlayers)));
        const byes = nextPowerOfTwo - numPlayers;

        let finalPlayerOrder: (Participant | 'BYE')[] = [];
        const playersWithByes = poolParticipants.slice(0, byes);
        const playersInFirstRound = poolParticipants.slice(byes);
        
        // This creates a more standard seeding where byes are distributed
        const rounds = Math.log2(nextPowerOfTwo);
        let playerOrderSeed: (Participant| 'BYE' | null)[] = [...poolParticipants];
        while(playerOrderSeed.length < nextPowerOfTwo){
            playerOrderSeed.push(null); // Placeholder for bye
        }

        // Distribute players and byes
        const finalOrder: (Participant| 'BYE')[] = [];
        const playersToDistribute = [...poolParticipants];
        for(let i=0; i<nextPowerOfTwo; i++){
            if(i < byes){
                finalOrder.push(playersToDistribute.shift()!);
                finalOrder.push('BYE');
                i++;
            } else if (playersToDistribute.length > 0) {
                 finalOrder.push(playersToDistribute.shift()!);
            }
        }
        
        while (finalOrder.length < nextPowerOfTwo) {
            finalOrder.push('BYE');
        }

        let roundPositions: { x: number; y: number }[] = [];
        let currentX = startX;
        
        // Draw initial players
        doc.setFontSize(5.5);
        doc.setFont('helvetica', 'normal');
        for (let i = 0; i < finalOrder.length; i++) {
            const player = finalOrder[i];
            const boxY = currentY + i * (playerBoxHeight + verticalGap);
            roundPositions.push({ x: currentX + playerBoxWidth, y: boxY + playerBoxHeight / 2 });
            
            if (player !== 'BYE') {
                doc.rect(currentX, boxY, playerBoxWidth, playerBoxHeight);
                const playerText = `${i + 1} ${player.district} ${player.name}`;
                doc.text(playerText, currentX + 1, boxY + playerBoxHeight / 2 + 1.5, {
                    maxWidth: playerBoxWidth - 2,
                    align: 'left',
                });
            }
        }

        // Draw connecting lines for all rounds
        let playersInRound = finalOrder.length;
        let roundIndex = 0;
        
        while (playersInRound > 1) {
            const nextRoundPositions: {x: number, y: number}[] = [];
            currentX += horizontalGap;

            for (let i = 0; i < playersInRound; i += 2) {
                const p1Pos = roundPositions[i];
                const p2Pos = roundPositions[i+1];

                const isP1Bye = finalOrder[i + Math.pow(2, roundIndex) -1] === 'BYE';
                const isP2Bye = finalOrder[i + 1 + Math.pow(2, roundIndex) - 1] === 'BYE';
                
                const midY = (p1Pos.y + p2Pos.y) / 2;

                if (!isP1Bye) {
                     doc.line(p1Pos.x, p1Pos.y, p1Pos.x + horizontalGap / 2, p1Pos.y);
                }
                if (!isP2Bye) {
                    doc.line(p2Pos.x, p2Pos.y, p2Pos.x + horizontalGap / 2, p2Pos.y);
                }
                
                if(!isP1Bye && !isP2Bye){
                    doc.line(p1Pos.x + horizontalGap / 2, p1Pos.y, p2Pos.x + horizontalGap / 2, p2Pos.y); // Vertical connector
                    doc.line(p1Pos.x + horizontalGap / 2, midY, p1Pos.x + horizontalGap, midY); // Horizontal to next round
                } else if (!isP1Bye) { // p1 gets a bye
                     doc.line(p1Pos.x, p1Pos.y, p1Pos.x + horizontalGap, p1Pos.y);
                } else if (!isP2Bye) { // p2 gets a bye
                     doc.line(p2Pos.x, p2Pos.y, p2Pos.x + horizontalGap, p2Pos.y);
                }
                 nextRoundPositions.push({ x: p1Pos.x + horizontalGap, y: midY });
            }
            roundPositions = nextRoundPositions;
            playersInRound /= 2;
            roundIndex++;
        }

        // Final line
        if (roundPositions.length > 0) {
            const lastPos = roundPositions[0];
            doc.line(lastPos.x, lastPos.y, lastPos.x + horizontalGap, lastPos.y);
        }

        const bracketHeight = nextPowerOfTwo * (playerBoxHeight + verticalGap);
        return startY + bracketHeight;
    };

    twoPools.forEach(({ name, participants: poolParticipants }) => {
      if (poolParticipants.length > 0) {
        if (yPos > 40 && yPos > pageHeight - 140) { // Check if space is left for another pool
            doc.addPage();
            yPos = 20; // Reset Y for new page
        }
        yPos = drawBracketForPool(poolParticipants, yPos, name);
        yPos += 10; // Spacing between pools
      }
    });

    doc.save(`${competition.competition_name}_pools.pdf`);
};


  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const { ageCategoryName, weightCategoryName } = getCategoryInfo(competition.age_category, competition.weight_category);
    
    pools.forEach(([poolName, poolParticipants]) => {
        if(poolName === 'unassigned' && poolParticipants.length === 0) return;
        const wsData = [
            ['Name', 'District', 'Age Category', 'Weight Category'],
            ...poolParticipants.map(p => [p.name, p.district, ageCategoryName, weightCategoryName])
        ];
        const ws = XLSX.utils.aoa_to_sheet(wsData);
        XLSX.utils.book_append_sheet(wb, ws, poolName.replace(/ /g, '_').substring(0, 31));
    });
    XLSX.writeFile(wb, `${competition.competition_name}_pools.xlsx`);
  };

  const hasAssignedPools = useMemo(() => pools.some(([key]) => key !== 'unassigned'), [pools]);


  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
            <div>
                <CardTitle>Pool Management</CardTitle>
                <CardDescription>Generate pools automatically or assign participants manually.</CardDescription>
            </div>
            <div className="flex items-center gap-2">
                <Button onClick={handleGeneratePools} disabled={isLoading}>
                    {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Shuffle className="mr-2 h-4 w-4" />}
                    Generate Pools
                </Button>
                {participants.length > 0 && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline">
                                <Download className="mr-2 h-4 w-4"/>
                                Export
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                            <DropdownMenuItem onClick={handleExportPDF}>Download as PDF</DropdownMenuItem>
                            <DropdownMenuItem onClick={handleExportExcel}>Download as Excel</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {participants.length === 0 ? (
             <div className="text-center py-10">
                <Users className="mx-auto h-12 w-12 text-muted-foreground" />
                <h3 className="mt-4 text-lg font-semibold">No Participants</h3>
                <p className="mt-2 text-sm text-muted-foreground">Add participants before managing pools.</p>
            </div>
        ) : pools.length === 1 && pools[0][0] === 'unassigned' ? (
          <Alert>
            <Shuffle className="h-4 w-4" />
            <AlertTitle>No Pools Generated</AlertTitle>
            <AlertDescription>
              Click 'Generate Pools' to automatically create balanced pools for your participants.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {pools.map(([poolName, poolParticipants]) => (
              <Card key={poolName}>
                <CardHeader>
                  <CardTitle className="capitalize">{poolName}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {poolParticipants.map(p => (
                    <div key={p.id} className="flex items-center justify-between text-sm">
                      <span>{p.name} <Badge variant="outline">{p.district}</Badge></span>
                      <Select
                        value={p.pool_assignment || 'unassigned'}
                        onValueChange={(newPool) => handleManualAssignment(p.id, newPool)}
                      >
                        <SelectTrigger className="w-32 h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {poolNames.map(name => (
                            <SelectItem key={name} value={name} className="capitalize">{name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

    
