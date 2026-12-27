// The made-up children `npm run seed:students` adds; scripts/database/cleanup.ts removes them.
type RosterEntry = { roll: number; name: string; avatar: string; gender: 'boy' | 'girl'; id?: string };

export const ROSTER: Record<string, RosterEntry[]> = {
  'Class 1': [
    { roll: 1, name: 'Aarav Reddy', avatar: '👦', gender: 'boy' },
    { roll: 2, name: 'Diya Sharma', avatar: '👧', gender: 'girl' },
    { roll: 3, name: 'Kiran Naidu', avatar: '🧒', gender: 'boy' },
    { roll: 4, name: 'Pooja Goud', avatar: '👧', gender: 'girl' },
    { roll: 5, name: 'Sai Charan', avatar: '👦', gender: 'boy' },
  ],
  'Class 2': [
    { roll: 1, name: 'Meera Rao', avatar: '👧', gender: 'girl' },
    { roll: 2, name: 'Rohan Varma', avatar: '👦', gender: 'boy' },
    { roll: 3, name: 'Sana Begum', avatar: '👧', gender: 'girl' },
    { roll: 4, name: 'Ganesh Yadav', avatar: '🧒', gender: 'boy' },
    { roll: 5, name: 'Keerthi Reddy', avatar: '👧', gender: 'girl' },
  ],
  'Class 3': [
    { roll: 1, name: 'Charan Teja', avatar: '👦', gender: 'boy' },
    { roll: 2, name: 'Lakshmi Priya', avatar: '👧', gender: 'girl' },
    { roll: 3, name: 'Vikram Singh', avatar: '🧒', gender: 'boy' },
    { roll: 4, name: 'Ayesha Fatima', avatar: '👧', gender: 'girl' },
    { roll: 5, name: 'Nikhil Kumar', avatar: '👦', gender: 'boy' },
  ],
  'Class 4': [
    { roll: 1, name: 'Anika Das', avatar: '👧', gender: 'girl' },
    { roll: 2, name: 'Harsha Vardhan', avatar: '👦', gender: 'boy' },
    { roll: 3, name: 'Zoya Khan', avatar: '👧', gender: 'girl' },
    { roll: 4, name: 'Manoj Rathod', avatar: '🧒', gender: 'boy' },
    { roll: 5, name: 'Swathi Chary', avatar: '👧', gender: 'girl' },
  ],
  'Class 5': [
    { roll: 1, name: 'Sneha Patel', avatar: '👧', gender: 'girl' },
    { roll: 2, name: 'Rahul Yadav', avatar: '👦', gender: 'boy' },
    { roll: 3, name: 'Divya Sri', avatar: '👧', gender: 'girl' },
    { roll: 4, name: 'Imran Shaik', avatar: '🧒', gender: 'boy' },
    { roll: 17, name: 'Arjun Kumar', avatar: '👦', gender: 'boy', id: 'PS20260017' },
  ],
  'Class 6': [
    { roll: 1, name: 'Bhavana Reddy', avatar: '👧', gender: 'girl' },
    { roll: 2, name: 'Tarun Goud', avatar: '👦', gender: 'boy' },
    { roll: 3, name: 'Nazia Begum', avatar: '👧', gender: 'girl' },
    { roll: 4, name: 'Srikanth Naik', avatar: '🧒', gender: 'boy' },
    { roll: 5, name: 'Harini Rao', avatar: '👧', gender: 'girl' },
  ],
  'Class 7': [
    { roll: 1, name: 'Ajay Kumar', avatar: '👦', gender: 'boy' },
    { roll: 2, name: 'Pranavi Sharma', avatar: '👧', gender: 'girl' },
    { roll: 3, name: 'Sameer Shaik', avatar: '🧒', gender: 'boy' },
    { roll: 4, name: 'Vaishnavi Goud', avatar: '👧', gender: 'girl' },
    { roll: 5, name: 'Ravi Teja', avatar: '👦', gender: 'boy' },
  ],
  'Class 8': [
    { roll: 1, name: 'Sahithi Reddy', avatar: '👧', gender: 'girl' },
    { roll: 2, name: 'Mahesh Yadav', avatar: '👦', gender: 'boy' },
    { roll: 3, name: 'Fathima Khan', avatar: '👧', gender: 'girl' },
    { roll: 4, name: 'Naveen Chary', avatar: '🧒', gender: 'boy' },
    { roll: 5, name: 'Sravani Naidu', avatar: '👧', gender: 'girl' },
  ],
  'Class 9': [
    { roll: 1, name: 'Akhil Varma', avatar: '👦', gender: 'boy' },
    { roll: 2, name: 'Deepika Rani', avatar: '👧', gender: 'girl' },
    { roll: 3, name: 'Arif Mohammed', avatar: '🧒', gender: 'boy' },
    { roll: 4, name: 'Spandana Rao', avatar: '👧', gender: 'girl' },
    { roll: 5, name: 'Venkatesh Naik', avatar: '👦', gender: 'boy' },
  ],
  'Class 10': [
    { roll: 1, name: 'Manasa Reddy', avatar: '👧', gender: 'girl' },
    { roll: 2, name: 'Karthik Goud', avatar: '👦', gender: 'boy' },
    { roll: 3, name: 'Shabana Begum', avatar: '👧', gender: 'girl' },
    { roll: 4, name: 'Prashanth Kumar', avatar: '🧒', gender: 'boy' },
    { roll: 5, name: 'Likhitha Sri', avatar: '👧', gender: 'girl' },
  ],
};

export const studentIdFor = (grade: string, roll: number) =>
  `PS2026${grade.replace(/\D/g, '')}${String(roll).padStart(3, '0')}`;

